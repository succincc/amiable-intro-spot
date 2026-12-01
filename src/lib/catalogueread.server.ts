// ============================================================================
// catalogueread.server.ts: the shared employer catalogue, the same read for
// every active member (apx/perf, owner requirement "universal performance
// equality", 1 Dec 2026).
//
// The catalogue is the list of employers the engine keeps for everybody:
// candidate careers pages, the cold tier, failure classes. It is not anybody's
// private record. It is kept under the owner's id (company_candidates rows the
// owner's discovery writes; the catalogue part of the owner's panel_summary),
// so a member's own row-level security does not reach it. Here a member who
// is ACTIVE (public.is_active_member(), asked as the signed-in person) reads
// it through the service client, and only:
//   - panel_summary: the `catalogue` key of the owner's row, selected as a
//     JSON path, so the owner's own counts (`mine`) are never even fetched;
//   - company_candidates: the owner's rows (the catalogue's keeper), the same
//     six columns the owner's list shows.
// Never another person's row, never anything of a member's: every query is
// pinned to the owner's id from app_owner. Anyone not active reads nothing.
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

export type CatalogueAccess = { owner: boolean; member: boolean };

/** Who may read the catalogue: the owner, or an active member; asked as the signed-in person. */
export async function catalogueAccess(sb: Sb): Promise<CatalogueAccess> {
  const own = await sb.rpc("is_app_owner");
  const owner = !own?.error && own?.data === true;
  if (owner) return { owner: true, member: true };
  const act = await sb.rpc("is_active_member");
  return { owner: false, member: !act?.error && act?.data === true };
}

/** The catalogue's keeper: the owner's id (app_owner), read with the service client. */
export async function keeperId(admin: Sb): Promise<string | null> {
  const { data, error } = await admin.from("app_owner").select("user_id").limit(1).maybeSingle();
  const id = !error && typeof data?.user_id === "string" ? data.user_id : null;
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/** The catalogue part of the keeper's kept summary, and only that part. */
export async function keptCatalogue(admin: Sb, keeper: string): Promise<{ [k: string]: unknown } | null> {
  const { data, error } = await admin.from("panel_summary").select("catalogue:body->catalogue").eq("user_id", keeper).maybeSingle();
  if (error || !data) return null;
  const c = (data as { catalogue?: unknown }).catalogue;
  return c && typeof c === "object" && !Array.isArray(c) ? (c as { [k: string]: unknown }) : null;
}

/** The catalogue's candidate rows, pinned to the keeper: a query on company_candidates with user_id = keeper. */
export function keeperCandidates(admin: Sb, keeper: string, columns: string, opts?: { count?: "exact" }) {
  return admin.from("company_candidates").select(columns, opts).eq("user_id", keeper);
}
