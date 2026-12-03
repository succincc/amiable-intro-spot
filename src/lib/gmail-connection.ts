import type { Tables } from "@/integrations/supabase/types";

type ConnectionRow = Pick<
  Tables<"google_tokens">,
  "refresh_token" | "email" | "connected_at" | "last_sync_at" | "last_error"
>;

/** Never send Gmail credentials to the Settings page. */
type SyncRow = {
  last_run_at?: string | null;
  last_status?: string | null;
  last_error?: string | null;
} | null;

/**
 * The last sync the Settings page shows. The mailbox job records each run in email_sync (last_run_at,
 * last_status), never in google_tokens.last_sync_at, which nothing writes: so the page said "never" while the
 * inbox filled (owner's live test, 2 Dec). The newer of the two is shown; a failed run is not a sync.
 */
export function lastSyncOf(row: ConnectionRow | null, sync: SyncRow): string | null {
  const own = sync && sync.last_status !== "failed" ? (sync.last_run_at ?? null) : null;
  const old = row?.last_sync_at ?? null;
  if (own && old) return Date.parse(own) >= Date.parse(old) ? own : old;
  return own ?? old;
}

export function gmailConnectionState(
  row: ConnectionRow | null,
  profileEmail?: string | null,
  sync: SyncRow = null,
) {
  const connected = Boolean(row?.refresh_token);
  const email = row?.email ?? null;
  const expected = (profileEmail ?? "").trim();

  // The applier submits every application as profile.email, so confirmations
  // and Workday verification codes arrive at THAT address. Connecting a
  // different mailbox raises no error anywhere: the sync succeeds and finds
  // nothing, forever, which is indistinguishable from "no replies yet". That
  // is a bad way to lose a week, so it gets said out loud.
  const mismatch =
    connected && email && expected && email.toLowerCase() !== expected.toLowerCase()
      ? `Applications are sent as ${expected}, but the connected mailbox is ${email}. ` +
        `Confirmations and verification codes arrive at ${expected}, so this sync cannot see them.`
      : null;

  return {
    connected,
    email,
    connected_at: row?.connected_at ?? null,
    last_sync_at: lastSyncOf(row, sync),
    last_error:
      (sync?.last_status === "failed" ? sync?.last_error : null) ?? row?.last_error ?? null,
    mismatch,
  };
}
