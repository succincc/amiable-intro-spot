// ============================================================================
// applications.server.ts: the Applications page's list (GENESIS polish).
// Exactly the postings Home counts as applications (appstatus.ts and
// homestats.ts): sent statuses with applied_at, not the person's own sends nor
// ones found already with the employer. Paged on the database with exact
// counts, so nothing is ever a slice of "your latest N". Read with the
// member's own session (row-level security); no person's id from the caller.
// ============================================================================
import { NOT_OURS, SENT_STATUSES, type AppStage } from "@/lib/appstatus";

type Err = { message: string; code?: string } | null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

export type ApplicationRow = {
  id: string;
  title: string;
  company: string | null;
  status: string;
  applied_at: string | null;
  confirm_state: string | null;
  confirmed_at: string | null;
  apply_mode: string | null;
  location: string | null;
  remote: boolean | null;
  url: string;
  apply_url: string | null;
};

export type ApplicationsPage = {
  rows: ApplicationRow[];
  /** Applications in this filter, exactly. */
  total: number;
  /** Per stage, exactly; their sum is every application. */
  counts: Record<AppStage, number>;
  next: number | null;
};

const COLUMNS =
  "id,title,company,status,applied_at,confirm_state,confirmed_at,apply_mode,location,remote,url,apply_url";
const MINE = ["apply_mode.is.null", `apply_mode.not.in.(${NOT_OURS.join(",")})`];
const OURS = MINE.join(",");
const UNCONFIRMED = ["confirm_state.is.null", "confirm_state.neq.confirmed"];
// One `or` per query: for awaiting, "not the person's own" and "not confirmed" spelled out as and-pairs.
export const AWAITING = MINE.flatMap((m) => UNCONFIRMED.map((c) => `and(${m},${c})`)).join(",");

/** The query for one stage (or every application), already narrowed to the Home definition. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function narrow(q: any, stage: AppStage | "all"): any {
  const base = q.in("status", [...SENT_STATUSES]).not("applied_at", "is", null);
  if (stage === "awaiting") return base.eq("status", "applied").or(AWAITING);
  const out = base.or(OURS);
  if (stage === "more_info") return out.eq("status", "needs_help");
  if (stage === "confirmed") return out.eq("status", "applied").eq("confirm_state", "confirmed");
  if (stage === "interview") return out.eq("status", "interview");
  if (stage === "offer") return out.eq("status", "offer");
  if (stage === "not_selected") return out.eq("status", "rejected");
  return out;
}

async function countOf(db: Db, stage: AppStage): Promise<number> {
  const r = (await narrow(db.from("jobs").select("id", { count: "exact", head: true }), stage)) as {
    count: number | null;
    error: Err;
  };
  if (r.error) throw new Error(r.error.message);
  return r.count ?? 0;
}

export async function readApplications(
  db: Db,
  input: { stage: AppStage | "all"; offset: number; limit: number },
): Promise<ApplicationsPage> {
  const [awaiting, confirmed, more_info, interview, offer, not_selected, page] = await Promise.all([
    countOf(db, "awaiting"),
    countOf(db, "confirmed"),
    countOf(db, "more_info"),
    countOf(db, "interview"),
    countOf(db, "offer"),
    countOf(db, "not_selected"),
    narrow(db.from("jobs").select(COLUMNS, { count: "exact" }), input.stage)
      .order("applied_at", { ascending: false })
      .order("id")
      .range(input.offset, input.offset + input.limit - 1) as Promise<{
      data: unknown;
      error: Err;
      count: number | null;
    }>,
  ]);
  if (page.error) throw new Error(page.error.message);
  const rows = (page.data ?? []) as ApplicationRow[];
  const total = page.count ?? rows.length;
  const next = input.offset + rows.length < total ? input.offset + rows.length : null;
  return { rows, total, counts: { awaiting, confirmed, more_info, interview, offer, not_selected }, next };
}
