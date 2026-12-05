import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { aboutFromSummary, titleFromOpenSearch } from "@/lib/employerlookup";
import { expandRole as expandFromLibrary, type Expansion } from "@/lib/rolelibrary";

const UA = "ApplyNow (job search assistant)";

/** What Wikipedia says the employer is, or null (not found, not reachable, or no clear page). Free, no key. */
async function researchEmployer(company: string): Promise<string | null> {
  const name = company.replace(/\s+/g, " ").trim().slice(0, 80);
  if (name.length < 2) return null;
  try {
    const search = new URL("https://en.wikipedia.org/w/api.php");
    search.searchParams.set("action", "opensearch");
    search.searchParams.set("search", name);
    search.searchParams.set("limit", "5");
    search.searchParams.set("namespace", "0");
    search.searchParams.set("format", "json");
    const found = await fetch(search.toString(), { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(5000) });
    if (!found.ok) return null;
    const title = titleFromOpenSearch(await found.json(), name);
    if (!title) return null;
    const page = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!page.ok) return null;
    return aboutFromSummary(await page.json());
  } catch {
    return null;
  }
}

/**
 * "Expand this job" (experience-block.tsx): the standard title, the usual duties and the skills for one role, from
 * what the person typed, the employer, and what research says the employer is (rolelibrary.ts). Suggestions only:
 * the person keeps or unticks each before anything is saved.
 */
export const expandJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { title?: string; company?: string; location?: string; details?: string }) => d)
  .handler(async ({ data }): Promise<Expansion> => {
    const company = String(data.company ?? "").slice(0, 120);
    const about = company ? await researchEmployer(company) : null;
    return expandFromLibrary({
      title: String(data.title ?? "").slice(0, 120),
      company,
      location: String(data.location ?? "").slice(0, 120),
      details: String(data.details ?? "").slice(0, 2000),
      about,
    });
  });
