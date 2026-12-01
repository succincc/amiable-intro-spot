// ============================================================================
// visibility.server.ts — the person's opt-in recruiter visibility, read and
// changed with their own session (own_rows), and the public portfolio page's
// one read (the panel's server, only the published chosen fields of an
// enabled, unrevoked page, and only while PUBLIC_PORTFOLIO_PAGES=1).
// Feature-detected: without migration 20261204151000 everything answers
// "not set up" and writes nothing. See visibility.ts for the rules.
// ============================================================================

import {
  type PageValue,
  buildPublished,
  chosenFields,
  FIELDS,
  publicView,
  searchKeywords,
  slugFrom,
} from "./visibility.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const missing = (e: any) =>
  /^(42703|42P01|PGRST204|PGRST205)$/.test(String(e?.code ?? "")) ||
  /does not exist|schema cache|could not find/i.test(String(e?.message ?? ""));

const COLS =
  "enabled, fields, public_page, slug, published, published_at, portfolio_url, contact_opt_in, talent_communities, revoked_at, updated_at";

export type VisibilityState = {
  ready: boolean;
  pagesOn: boolean;
  enabled: boolean;
  fields: Record<string, true>;
  publicPage: boolean;
  slug: string | null;
  published: Record<string, PageValue> | null;
  publishedAt: string | null;
  contactOptIn: boolean;
  portfolioUrl: string | null;
  keywords: string[];
  revokedAt: string | null;
  choices: typeof FIELDS;
  never: string;
};

const NEVER_SAID =
  "Never shown: work authorization, sponsorship, citizenship, date of birth, veteran, disability, gender, race or ethnicity, salary, street address, or anything about your applications. Introductions only for a message you approve, one at a time.";

export const pagesOn = () => process.env["PUBLIC_PORTFOLIO_PAGES"] === "1";

export async function readVisibility(supabase: any): Promise<VisibilityState> {
  const { data, error } = await supabase.from("recruiter_visibility").select(COLS).maybeSingle();
  const row = error ? null : data;
  const published = row?.published && typeof row.published === "object" ? row.published : null;
  return {
    ready: !error || !missing(error),
    pagesOn: pagesOn(),
    enabled: row?.enabled === true,
    fields: chosenFields(row?.fields),
    publicPage: row?.public_page === true,
    slug: row?.slug ?? null,
    published,
    publishedAt: row?.published_at ?? null,
    contactOptIn: row?.contact_opt_in === true,
    portfolioUrl: row?.portfolio_url ?? null,
    keywords: published ? searchKeywords(published) : [],
    revokedAt: row?.revoked_at ?? null,
    choices: FIELDS,
    never: NEVER_SAID,
  };
}

export type VisibilityChange = {
  enabled?: boolean;
  fields?: Record<string, boolean>;
  public_page?: boolean;
  contact_opt_in?: boolean;
  portfolio_url?: string | null;
};

/** Save the person's choices. Turning anything on never publishes: publishing is its own step. */
export async function saveVisibility(
  supabase: any,
  userId: string,
  change: VisibilityChange,
): Promise<{ ok: boolean; error?: string }> {
  const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
  if (typeof change.enabled === "boolean") row["enabled"] = change.enabled;
  if (change.fields) row["fields"] = chosenFields(change.fields);
  if (typeof change.public_page === "boolean") row["public_page"] = change.public_page;
  if (typeof change.contact_opt_in === "boolean") row["contact_opt_in"] = change.contact_opt_in;
  if (change.portfolio_url !== undefined) {
    const u = change.portfolio_url === null ? null : String(change.portfolio_url).trim();
    if (u !== null && !/^https:\/\/[^\s]{4,490}$/.test(u))
      return { ok: false, error: "A portfolio link starts with https://." };
    row["portfolio_url"] = u;
  }
  // Turning the feature on again after a revoke starts from nothing published.
  if (change.enabled === true) row["revoked_at"] = null;
  const { error } = await supabase
    .from("recruiter_visibility")
    .upsert(row, { onConflict: "user_id" });
  if (error)
    return {
      ok: false,
      error: missing(error)
        ? "Recruiter visibility is not set up on this account yet."
        : "That could not be saved.",
    };
  return { ok: true };
}

/** Publish the page from the person's own profile facts now, the chosen fields only. */
export async function publishVisibility(
  supabase: any,
  userId: string,
): Promise<{ ok: boolean; error?: string; published?: Record<string, PageValue> }> {
  const { data: v, error } = await supabase.from("recruiter_visibility").select(COLS).maybeSingle();
  if (error)
    return {
      ok: false,
      error: missing(error)
        ? "Recruiter visibility is not set up on this account yet."
        : "That could not be read.",
    };
  if (!v?.enabled) return { ok: false, error: "Turn recruiter visibility on first." };
  const { data: p } = await supabase
    .from("profile")
    .select(
      "full_name, preferred_name, email, phone, city, state, target_role, years_experience, education_level, willing_to_relocate, earliest_start, linkedin_url, github_url, portfolio_url",
    )
    .maybeSingle();
  const { data: sc } = await supabase.from("search_config").select("titles").maybeSingle();
  const facts = { ...(p ?? {}), portfolio_url: v.portfolio_url ?? p?.portfolio_url ?? null };
  const published = buildPublished(facts, sc?.titles ?? [], v.fields, v.contact_opt_in === true);
  const slug = v.slug ?? slugFrom(crypto.getRandomValues(new Uint8Array(24)));
  const { error: saveErr } = await supabase
    .from("recruiter_visibility")
    .update({
      published,
      published_at: new Date().toISOString(),
      slug,
      revoked_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
  if (saveErr) return { ok: false, error: "That could not be saved." };
  return { ok: true, published };
}

/** Revoke: off, the page gone, nothing published kept. */
export async function revokeVisibility(
  supabase: any,
  userId: string,
): Promise<{ ok: boolean; error?: string }> {
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("recruiter_visibility")
    .update({
      enabled: false,
      public_page: false,
      published: null,
      published_at: null,
      slug: null,
      revoked_at: now,
      updated_at: now,
    })
    .eq("user_id", userId);
  if (error)
    return {
      ok: false,
      error: missing(error)
        ? "Recruiter visibility is not set up on this account yet."
        : "That could not be saved.",
    };
  // Any introduction still authorised is revoked with it.
  await supabase
    .from("recruiter_intro_auth")
    .update({ revoked_at: now })
    .eq("user_id", userId)
    .is("used_at", null)
    .is("revoked_at", null);
  return { ok: true };
}

/** Record the person's authorisation of ONE exact introduction message to one domain (nothing is sent from here). */
export async function authorizeIntroduction(
  supabase: any,
  userId: string,
  draftHash: string,
  domain: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!/^[0-9a-f]{64}$/.test(draftHash) || !/^[a-z0-9.-]{3,253}$/.test(domain))
    return { ok: false, error: "Not a message and a recipient." };
  const { data: v } = await supabase.from("recruiter_visibility").select("enabled").maybeSingle();
  if (!v?.enabled) return { ok: false, error: "Turn recruiter visibility on first." };
  const { error } = await supabase
    .from("recruiter_intro_auth")
    .upsert(
      { user_id: userId, draft_hash: draftHash, recipient_domain: domain },
      { onConflict: "user_id,draft_hash", ignoreDuplicates: true },
    );
  if (error)
    return {
      ok: false,
      error: missing(error)
        ? "Recruiter visibility is not set up on this account yet."
        : "That could not be saved.",
    };
  return { ok: true };
}

/** The public page: read by the panel's server (service role), one slug, only what publicView allows. */
export async function publicPortfolio(
  admin: any,
  slug: string,
): Promise<Record<string, PageValue> | null> {
  if (!pagesOn() || !/^[a-z0-9]{16,32}$/.test(slug)) return null;
  const { data, error } = await admin
    .from("recruiter_visibility")
    .select("enabled, public_page, revoked_at, published, fields, contact_opt_in")
    .eq("slug", slug)
    .maybeSingle();
  if (error || !data) return null;
  return publicView(data, true);
}
