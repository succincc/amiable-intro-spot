// Removing a person (removeMember, members.functions.ts), the part that is
// not the login itself.
//
// Deleting the login (auth.admin.deleteUser) removes every row whose user_id
// references auth.users with ON DELETE CASCADE. Three tables carry a user_id
// with no such reference, so a removed person's rows stayed in them: their
// assessments (with the employer's words and the person's brief), their
// postings' event log, and the postings they were shown. Found on the
// production structure (loadtest/removal.test.sql, which also fails when a
// new table with a user_id neither cascades nor is listed here).
//
// app_owner is never touched: the owner is never removed from here.

export const MEMBER_LEFTOVER_TABLES = ["assessments", "job_events", "posting_seen"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPersonId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** Why this person may not be removed by this caller, or null. Pure. */
export function removalRefusal(callerId: string | null | undefined, target: string, targetIsOwner: boolean, targetListed: boolean): string | null {
  if (!isPersonId(target)) return "Not a person on the list.";
  if (callerId && callerId.toLowerCase() === target.toLowerCase()) return "The owner's own login is not removed from here.";
  if (targetIsOwner) return "The owner's own login is not removed from here.";
  if (!targetListed) return "Not a person on the list.";
  return null;
}

type Deleter = {
  from: (t: string) => { delete: () => { eq: (c: string, v: string) => PromiseLike<{ error: { message: string } | null }> } };
};

/**
 * Deletes the person's rows the login's cascade does not reach, by user_id
 * only (never anyone else's). Returns the tables that could not be emptied.
 */
export async function removeLeftovers(admin: Deleter, userId: string): Promise<string[]> {
  if (!isPersonId(userId)) throw new Error("not a person id");
  const failed: string[] = [];
  for (const t of MEMBER_LEFTOVER_TABLES) {
    const r = await admin.from(t).delete().eq("user_id", userId);
    if (r?.error) failed.push(t);
  }
  return failed;
}
