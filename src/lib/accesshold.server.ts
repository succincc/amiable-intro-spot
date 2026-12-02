/**
 * A login is held until the owner says yes (deep scan of 6c993ac, Critical:
 * "pre-approval account creation", src/routes/api/public/access/request.ts).
 *
 * The public door makes a login with the caller's own password, before the
 * owner has answered. Until now nothing stopped that login from signing in:
 * row-level security kept a pending person out of every workspace table
 * (is_active_member), but a signed-in session still reached every server
 * function that only asks "is somebody signed in" (requireSupabaseAuth). The
 * root fix is at the sign-in itself: a login made by the door is held (Auth's
 * own ban) from the moment it is made, and released only when the owner
 * approves. A held login gets no session and cannot refresh one, so it
 * reaches no table, no server function and no route.
 *
 *   made by the door   -> held
 *   pending            -> held
 *   denied (refused,
 *     or suspended)    -> held again; its refresh is refused at once
 *   approved           -> released
 *   the owner          -> never touched
 *   removed            -> the login is deleted (members.functions removeMember)
 *
 * The owner's yes takes effect at once through decideMember; the scheduled
 * tick runs syncHolds as well, so an approval made any other way (the panel's
 * direct update of members.status) is honoured within one tick, and every
 * login made before this change is brought into line on the first one.
 *
 * Only holds this module made are ever released: a hold is recognised by
 * lasting more than fifty years. Logs carry counts only.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** Auth's ban, as long as Auth takes: about a hundred years. */
export const HOLD = "876000h";
/** "none" lifts a ban in Auth. */
export const RELEASE = "none";
/** A ban this long is ours; a shorter one was made by someone else and is left alone. */
const OURS_AFTER_MS = 50 * 365 * 24 * 3_600_000;

export type Standing = "pending" | "approved" | "denied";

export function heldNow(bannedUntil: unknown, now = Date.now()): boolean {
  const t = Date.parse(String(bannedUntil ?? ""));
  return Number.isFinite(t) && t > now;
}

export function heldByUs(bannedUntil: unknown, now = Date.now()): boolean {
  const t = Date.parse(String(bannedUntil ?? ""));
  return Number.isFinite(t) && t - now > OURS_AFTER_MS;
}

/** What a login of this standing should be: held, or free. */
export function shouldHold(status: unknown): boolean {
  return status !== "approved";
}

/**
 * Which logins to hold and which to release, from the request list and the
 * logins as Auth has them. The owner is never touched; a login with no
 * request behind it is not this module's to judge (the owner's own, or one
 * the door is still filing) and is left alone; a ban someone else made is
 * never lifted.
 */
export function planHolds(
  members: Array<{ user_id: string; status: unknown }>,
  logins: Array<{ id: string; banned_until?: unknown }>,
  owners: Set<string>,
  now = Date.now(),
): { hold: string[]; release: string[] } {
  const banned = new Map(logins.map((u) => [u.id, u.banned_until]));
  const hold: string[] = [];
  const release: string[] = [];
  for (const m of members) {
    const id = String(m.user_id ?? "");
    if (!id || owners.has(id) || !banned.has(id)) continue;
    const until = banned.get(id);
    if (shouldHold(m.status)) {
      if (!heldNow(until, now)) hold.push(id);
    } else if (heldByUs(until, now)) {
      release.push(id);
    }
  }
  return { hold, release };
}

/** Hold or release one login. Returns an error message, or "" when done. */
export async function setHold(authAdmin: Any, userId: string, held: boolean): Promise<string> {
  try {
    const { error } = await authAdmin.updateUserById(userId, {
      ban_duration: held ? HOLD : RELEASE,
    });
    return error ? String(error.message ?? error).slice(0, 120) : "";
  } catch (e) {
    return String((e as Error)?.message ?? e).slice(0, 120);
  }
}

/** Every login, a page at a time (the list is at most a few hundred). */
async function allLogins(authAdmin: Any): Promise<Array<{ id: string; banned_until?: unknown }>> {
  const out: Array<{ id: string; banned_until?: unknown }> = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await authAdmin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(String(error.message ?? error));
    const users = (data?.users ?? []) as Array<{ id: string; banned_until?: unknown }>;
    out.push(...users.map((u) => ({ id: u.id, banned_until: u.banned_until })));
    if (users.length < 1000) break;
  }
  return out;
}

/**
 * Bring every login into line with the request list. Counts only.
 * Feature-detected: without a members table there is nothing to do.
 */
export async function syncHolds(
  db: Any,
  authAdmin: Any,
): Promise<{ ok: boolean; held: number; released: number; failed: number; note?: string }> {
  try {
    const { data: members, error } = await db.from("members").select("user_id, status").limit(1000);
    if (error) return { ok: false, held: 0, released: 0, failed: 0, note: "request list not read" };
    const { data: ownerRows } = await db.from("app_owner").select("user_id");
    const owners = new Set<string>(
      ((ownerRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id),
    );
    if (!owners.size)
      return {
        ok: false,
        held: 0,
        released: 0,
        failed: 0,
        note: "owner not read; nothing changed",
      };
    const plan = planHolds(members ?? [], await allLogins(authAdmin), owners);
    let failed = 0;
    for (const id of plan.hold) if (await setHold(authAdmin, id, true)) failed++;
    for (const id of plan.release) if (await setHold(authAdmin, id, false)) failed++;
    return { ok: failed === 0, held: plan.hold.length, released: plan.release.length, failed };
  } catch (e) {
    return {
      ok: false,
      held: 0,
      released: 0,
      failed: 0,
      note: String((e as Error)?.message ?? e).slice(0, 80),
    };
  }
}
