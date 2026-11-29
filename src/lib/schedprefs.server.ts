/* eslint-disable @typescript-eslint/no-explicit-any */
// ============================================================================
// schedprefs.server.ts — a person's scheduling preferences (schedprefs.ts),
// read and saved with their own rows, and what the settings page shows of
// them: shared by scheduling.functions.ts and by every place that offers,
// confirms or books a time (replyplan.server.ts, calendar.server.ts,
// dial.server.ts, booking.server.ts).
//
// No row means no preferences: `loadSchedPrefs` answers null and every
// caller then does exactly what it did before preferences existed. A row
// that cannot be read (the table is not there yet, or the request failed)
// is also null, so a failure never widens what may be offered and never
// switches booking from links on.
// ============================================================================

import { BOOK_LINKS_COPY, cleanPrefs, DEFAULT_PREFS, PREFS_COPY, validatePrefs, zoneFor, type SchedPrefs } from "@/lib/schedprefs";
import { SCHED_PROVIDERS, type SchedProvider } from "@/lib/schedlink";

/** The person's saved preferences, or null where they have none (or they cannot be read). */
export async function loadSchedPrefs(supabase: any): Promise<SchedPrefs | null> {
  try {
    const { data, error } = await supabase.from("scheduling_prefs").select("*").limit(1).maybeSingle();
    if (error || !data) return null;
    return cleanPrefs(data);
  } catch {
    return null;
  }
}

/**
 * The zone a person's times are read and said in: the one their scheduling
 * preferences name, else the profile's where it has one, else Eastern (as
 * it was before anybody could set one).
 */
export async function personZone(supabase: any, profile: { timezone?: string | null } | null | undefined): Promise<string> {
  return zoneFor(await loadSchedPrefs(supabase), profile?.timezone);
}

export type SchedulingSettings = {
  /** False until the database has scheduling preferences (migration 20261130221000). */
  ready: boolean;
  /** Whether the person has saved any; until they do, nothing is narrowed. */
  saved: boolean;
  prefs: SchedPrefs;
  /** The zone times are read in: the preferences' own, else the profile's. */
  zone: string;
  copy: typeof PREFS_COPY;
  bookFromLinks: {
    on: boolean;
    /** The "arrange interview times" switch (reply_switches.scheduling): booking from links needs it on too. */
    schedulingOn: boolean;
    /** True only when both are on. Even then nothing is booked unless the owner has allowed the page's provider. */
    effective: boolean;
    copy: typeof BOOK_LINKS_COPY;
    /** What is done with each scheduling system's links. */
    providers: SchedProvider[];
    /** Said under the switch, always. */
    status: string;
  };
};

export async function readScheduling(supabase: any): Promise<SchedulingSettings> {
  const { data: row, error } = await supabase.from("scheduling_prefs").select("*").limit(1).maybeSingle();
  const ready = !error;
  const prefs = ready ? cleanPrefs(row) : null;
  const { data: profile } = await supabase.from("profile").select("*").limit(1).maybeSingle();
  let schedulingOn = false;
  try {
    const { data: sw } = await supabase.from("reply_switches").select("scheduling").limit(1).maybeSingle();
    schedulingOn = sw?.scheduling === true;
  } catch {
    schedulingOn = false;
  }
  const on = prefs?.book_from_links === true;
  return {
    ready,
    saved: Boolean(prefs),
    prefs: prefs ?? DEFAULT_PREFS,
    zone: zoneFor(prefs, profile?.timezone),
    copy: PREFS_COPY,
    bookFromLinks: {
      on,
      schedulingOn,
      effective: on && schedulingOn,
      copy: BOOK_LINKS_COPY,
      providers: SCHED_PROVIDERS,
      status:
        "Not live yet: no scheduling system is on the owner's allow-list, so every scheduling link still comes to you to pick. Turning this on records your consent for when one is.",
    },
  };
}

/** Save the person's preferences (their own row). Whatever is not given keeps its saved value, or the default. */
export async function saveScheduling(supabase: any, input: Partial<Record<keyof SchedPrefs, unknown>>): Promise<{ ok: boolean; error?: string; prefs?: SchedPrefs }> {
  const { data: row, error } = await supabase.from("scheduling_prefs").select("*").limit(1).maybeSingle();
  if (error) return { ok: false, error: "Scheduling preferences are not set up yet." };
  const checked = validatePrefs(input, cleanPrefs(row) ?? DEFAULT_PREFS);
  if (!checked.ok) return { ok: false, error: checked.error };
  const prefs = checked.prefs;
  const { data: changed, error: e1 } = await supabase.from("scheduling_prefs").update(prefs).not("user_id", "is", null).select("user_id");
  if (e1) return { ok: false, error: "The preferences could not be saved." };
  if (!changed?.length) {
    const { error: e2 } = await supabase.from("scheduling_prefs").insert(prefs);
    if (e2) {
      // Made by another request meanwhile: change it.
      const { error: e3 } = await supabase.from("scheduling_prefs").update(prefs).not("user_id", "is", null);
      if (e3) return { ok: false, error: "The preferences could not be saved." };
    }
  }
  return { ok: true, prefs };
}
