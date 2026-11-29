// ============================================================================
// reconsider.server.ts: offering one posting to the applier again, on the
// person's own say, with their own session (reconsider.ts). The database
// decides (reconsider_posting, migration 20261129171000): a posting never
// pressed goes back to the queue; one that may already be with the employer
// only with the person's explicit confirmation, after the warning. Where
// the database does not have that function yet, nothing uncertain is ever
// put back, and a posting is put back only where nothing on its record
// says it may have been pressed.
// ============================================================================

import { resultOf, type ReconsiderInfo, type ReconsiderResult } from "@/lib/reconsider";
import { notThereYet } from "@/lib/review.server";

type Err = { message: string; code?: string } | null;
export type ReconsiderDb = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (t: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Err }>;
};

const missing = (e: Err) =>
  notThereYet(e) ||
  /PGRST202|function .* does not exist|could not find the function/i.test(
    `${e?.code ?? ""} ${e?.message ?? ""}`,
  );

const PRESSED_NOTE =
  /pressed submit|clicked submit|submit was pressed|resubmit|(was|been|and) submitted|page (is |has )?(now )?(loaded|loading)|gave up after|may (be with the employer|have gone through)|never sent again/i;

export async function reconsiderPosting(
  db: ReconsiderDb,
  jobId: string,
  confirm: boolean,
): Promise<ReconsiderResult> {
  const r = await db.rpc("reconsider_posting", { p_job: jobId, p_confirm: confirm === true });
  if (!r.error) return resultOf((r.data ?? { state: "gone" }) as ReconsiderInfo);
  if (!missing(r.error)) throw new Error(r.error.message);
  // An older database: only a posting nothing says was pressed.
  const { data: row, error } = await db
    .from("jobs")
    .select("id,status,help_reason,applied_at,confirmed_at,last_error,submitted_at")
    .eq("id", jobId)
    .maybeSingle();
  if (error && !notThereYet(error)) throw new Error(error.message);
  const j = row as Record<string, unknown> | null;
  if (!j) return resultOf({ state: "gone" });
  if (
    j["applied_at"] ||
    j["confirmed_at"] ||
    ["applied", "interview", "offer", "rejected"].includes(String(j["status"]))
  )
    return resultOf({ state: "refused", reason: "sent" });
  const uncertain =
    Boolean(j["submitted_at"]) ||
    ["unconfirmed", "interrupted", "submitting"].includes(String(j["help_reason"] ?? "")) ||
    PRESSED_NOTE.test(
      String(j["last_error"] ?? "").replace(/pressed submit; the form refused it/gi, ""),
    );
  if (uncertain) return resultOf({ state: "unavailable", uncertain: true });
  const { error: upd } = await db
    .from("jobs")
    .update({ status: "queued", help_reason: null, attempts: 0 })
    .eq("id", jobId)
    .is("applied_at", null);
  if (upd) throw new Error(upd.message);
  return resultOf({ state: "requeued", uncertain: false });
}
