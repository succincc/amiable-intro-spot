import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { rolesFrom } from "@/lib/roles";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function mine(context: { supabase: unknown; userId: string }): Promise<Any> {
  const { forUser } = await import("@/lib/scope.server");
  return forUser(context.supabase, context.userId);
}

const sameTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * A resume has just been saved: read off it what a person should not have
 * to type again. The job titles to search for, where none are set, and the
 * jobs they have held, where the experience bank is empty. What is already
 * there is never overwritten.
 */
export const afterResume = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = await mine(context);
    const out = { titles: 0, roles: 0, offered: 0 };
    const { data: profile } = await sb.from("profile").select("resume_text,target_role").eq("id", 1).maybeSingle();
    const resume = String(profile?.resume_text ?? "");
    if (resume.trim().length < 200) return out;

    const { data: cfg } = await sb.from("search_config").select("titles,exclude_titles,no_go_patterns").eq("id", 1).maybeSingle();
    if (cfg && !(cfg.titles ?? []).length) {
      // Only the titles their record points to are saved; the rest are
      // offered one press at a time (titleSuggestions, addTitle), and those
      // of another line of work never (titlerank.ts).
      const { rankedTitles } = await import("@/lib/titles.server");
      const ranked = await rankedTitles({ resume, profile, exclude: [...(cfg.exclude_titles ?? []), ...(cfg.no_go_patterns ?? [])], limit: 75 });
      const titles = ranked.kept;
      out.offered = ranked.offered.length;
      if (titles.length) {
        const { error } = await sb.from("search_config").update({ titles, updated_at: new Date().toISOString() }).eq("id", 1);
        if (!error) out.titles = titles.length;
      }
    }

    const { count } = await sb.from("experience").select("id", { count: "exact", head: true });
    if (!count) {
      const roles = rolesFrom(resume);
      if (roles.length) {
        const { error } = await sb.from("experience").insert(roles.map((r) => ({ company: r.company, title: r.title, location: r.location, start_date: r.start_date, end_date: r.end_date, details: r.details })));
        if (!error) out.roles = roles.length;
      }
    }
    // Genesis GEN-ROLES: a new resume remakes the person's Eligible Roles
    // (their approvals and exclusions kept); a database without migration
    // 20261213140000 answers "not set up" and nothing changes.
    try {
      const { getEligible } = await import("@/lib/eligible.server");
      await getEligible(sb);
    } catch {
      // The catalog is remade the next time it is opened.
    }
    return out;
  });

/**
 * "Add eligible roles": every title the resume shows this person could be
 * hired for, added to the ones they already search for. Nothing is removed,
 * and a title they have excluded is not put back.
 */
export const addEligibleTitles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = await mine(context);
    const { data: profile } = await sb.from("profile").select("resume_text,target_role").eq("id", 1).maybeSingle();
    const resume = String(profile?.resume_text ?? "");
    if (resume.trim().length < 200) return { ok: false as const, message: "Add your resume first; the roles are read from it." };
    const { data: cfg } = await sb.from("search_config").select("titles,exclude_titles,no_go_patterns").eq("id", 1).maybeSingle();
    const have: string[] = cfg?.titles ?? [];
    // Every title their record points to (kept and offered, ranked against
    // the ones they already search for); never one of another line of work.
    const { rankedTitles } = await import("@/lib/titles.server");
    const ranked = await rankedTitles({ resume, profile, typed: have, exclude: [...(cfg?.exclude_titles ?? []), ...(cfg?.no_go_patterns ?? [])], limit: 160, ladder: true });
    const found = [...ranked.kept, ...ranked.offered];
    const seen = new Set(have.map(sameTitle));
    const fresh = found.filter((t) => !seen.has(sameTitle(t)) && seen.add(sameTitle(t)));
    if (!fresh.length) return { ok: true as const, added: 0, titles: have };
    const titles = [...have, ...fresh];
    const { error } = await sb.from("search_config").update({ titles, updated_at: new Date().toISOString() }).eq("id", 1);
    return error ? { ok: false as const, message: error.message } : { ok: true as const, added: fresh.length, titles };
  });

/**
 * The titles offered to a person, one press each: those their resume and
 * their saved titles point to that are not saved yet (titlerank.ts
 * "offered"; "kept" ones not saved, too, where they removed none of them).
 * Never a title of another line of work.
 */
export const titleSuggestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = await mine(context);
    const { data: profile } = await sb.from("profile").select("resume_text,target_role").eq("id", 1).maybeSingle();
    const resume = String(profile?.resume_text ?? "");
    if (resume.trim().length < 200) return { titles: [] as string[] };
    const { data: cfg } = await sb.from("search_config").select("titles,exclude_titles,no_go_patterns").eq("id", 1).maybeSingle();
    const have: string[] = cfg?.titles ?? [];
    const { rankedTitles } = await import("@/lib/titles.server");
    const ranked = await rankedTitles({ resume, profile, typed: have, exclude: [...(cfg?.exclude_titles ?? []), ...(cfg?.no_go_patterns ?? [])], limit: 75 });
    const seen = new Set(have.map(sameTitle));
    return { titles: [...ranked.kept, ...ranked.offered].filter((t) => !seen.has(sameTitle(t)) && seen.add(sameTitle(t))).slice(0, 40) };
  });

/** One offered title added to the person's search titles (one press). Nothing else is changed. */
export const addTitle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { title: string }) => ({ title: String(d?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80) }))
  .handler(async ({ context, data }) => {
    if (!data.title) return { ok: false as const, message: "No title to add." };
    const sb = await mine(context);
    const { data: cfg } = await sb.from("search_config").select("titles").eq("id", 1).maybeSingle();
    const have: string[] = cfg?.titles ?? [];
    if (have.some((t) => sameTitle(t) === sameTitle(data.title))) return { ok: true as const, added: 0, titles: have };
    const titles = [...have, data.title];
    const { error } = await sb.from("search_config").update({ titles, updated_at: new Date().toISOString() }).eq("id", 1);
    return error ? { ok: false as const, message: error.message } : { ok: true as const, added: 1, titles };
  });

