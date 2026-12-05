// ============================================================================
// foundation.server.ts: "Confirm these once" (agent QZERO, owner's directive of 3 Dec 2026).
//
// The one-time statements, facts, standing answers and preferences the person's last Resolve All pass still waits on,
// each with the applications answering it releases, most first. The engine computes it in the pass (foundation.mjs,
// counted without writing anything) and keeps it in resolve_passes.detail.foundation; this reads the newest pass that
// has it, for the person's own rows (RLS). An item the person has answered since that pass is marked, never dropped
// (the next pass, which the save starts, applies it). The same list is the onboarding checklist for a new member: with
// no pass yet it is empty, and onboarding asks the facts it always asks. Nothing here answers or saves.
// ============================================================================

import { answeredAt } from "@/lib/resolveall.server";
import { SELFID } from "@/lib/selfid";
import { confirmedHistory } from "@/lib/questionnaire";
import { STANDING, type StandingKey, standingAskable } from "@/lib/standing";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type FoundationItem = {
  /** The pass's own id: "statement:<id>", "fact:<field>", "standing:<key>", "availability:profile", "selfid:<cat>", "profile:<field>". */
  ask: string;
  label: string;
  /** Parked applications that ask it. */
  postings: number;
  /** Applications answering it releases: tried in the pass where an answer could be tried, else those it alone holds. */
  releases: number;
  /** Whether `releases` was measured by trying an answer in the pass (true) or counted from what it alone holds. */
  measured: boolean;
  /** The pass read only part of its postings within its time budget: `releases` is a floor ("at least"). */
  atLeast: boolean;
  answeredSincePass: boolean;
  /** Question Zero 2.0: one of the universal facts every member confirms once, listed before any pass asks it. */
  universal?: boolean;
};

export type FoundationState = { ready: boolean; at: string | null; items: FoundationItem[] };

type KeptRow = {
  ask?: unknown;
  label?: unknown;
  postings?: unknown;
  alone?: unknown;
  releasable?: unknown;
  partial?: unknown;
};

/** Pure: the kept rows as the panel shows them, most released first. */
export function foundationItems(
  kept: unknown,
  answered: Map<string, number> = new Map(),
  passAt = "",
): FoundationItem[] {
  const rows = Array.isArray(kept) ? (kept as KeptRow[]) : [];
  const at = Date.parse(passAt);
  return rows
    .filter((r) =>
      /^(statement|fact|standing|selfid|profile|availability):[a-z_0-9]+$/.test(
        String(r?.ask ?? ""),
      ),
    )
    // Skew tolerance (cert/ui2): an engine ahead of the panel may list an ask this panel cannot save; it is left
    // out rather than shown as a control that can only fail.
    .filter((r) => panelCanSave(String(r?.ask ?? "")))
    .map((r) => {
      const measured =
        r.releasable !== null &&
        r.releasable !== undefined &&
        Number.isFinite(Number(r.releasable));
      const when = answered.get(String(r.ask));
      return {
        ask: String(r.ask),
        label: String(r.label ?? "").slice(0, 300),
        postings: Number(r.postings) || 0,
        releases: measured ? Number(r.releasable) || 0 : Number(r.alone) || 0,
        measured,
        atLeast: !measured || r.partial === true,
        answeredSincePass: when !== undefined && (!Number.isFinite(at) || when > at),
      };
    })
    .sort(
      (a, b) =>
        Number(b.ask === "standing:unlisted_employers") -
          Number(a.ask === "standing:unlisted_employers") ||
        b.releases - a.releases ||
        b.postings - a.postings,
    );
}

/**
 * Question Zero 2.0: the facts every member confirms once (each settles a family of questions on every employer's
 * form): listed for a new member before any pass, and for everyone until given. Labels are the person's.
 */
// Owner's decision of 5 Dec 2026: the employment history statements (the employers not on the resume, where relatives
// and contacts work, and so whether the resume lists every employer) are assumed for every member ("none", "unsure")
// and are no longer asked here; they are shown, and changed, in Profile (standing.ts STANDING_DEFAULTS).
export const UNIVERSAL_FOUNDATION: { ask: string; label: string }[] = [
  {
    ask: "profile:date_of_birth",
    label:
      "Your date of birth (optional; kept private; never typed into a form: used only to answer age questions yes or no, or by age range)",
  },
];

/**
 * Whether an item is asked at all (owner's decisions of 5 Dec 2026): never a standing answer the owner's default gives
 * (standing.ts STANDING_DEFAULTS), nor the age while a date of birth is on file, nor the complete-history statement or
 * the relatives statement where the history and the relatives are read from the person's answers or the defaults. Pure.
 */
export function foundationAsked(
  ask: string,
  { dobOnFile = false, historySettled = true }: { dobOnFile?: boolean; historySettled?: boolean } = {},
): boolean {
  const [kind, key = ""] = ask.split(":");
  if (kind === "standing") return standingAskable(key as StandingKey, { dobOnFile });
  if (ask === "statement:relatives") return false;
  if (ask === "statement:resume_complete") return !historySettled;
  return true;
}

/** Whether this panel has a working save for an ask: a standing key it knows, a self-identification category it
 *  knows; every other kind (statement, fact, profile, availability) is saved by its own known path. */
export function panelCanSave(ask: string): boolean {
  const [kind, key = ""] = ask.split(":");
  if (kind === "standing") return key in STANDING;
  if (kind === "selfid") return key in SELFID;
  return ["statement", "fact", "profile", "availability"].includes(String(kind));
}

/** Pure: the universal facts not on the pass's list and not yet given, after the pass's own (releases unknown: 0, at least). */
export function withUniversal(
  items: FoundationItem[],
  answered: Map<string, number>,
  dobOnFile: boolean,
): FoundationItem[] {
  const have = new Set(items.map((i) => i.ask));
  const more = UNIVERSAL_FOUNDATION.filter(
    (u) =>
      panelCanSave(u.ask) &&
      !have.has(u.ask) && !answered.has(u.ask) && !(u.ask === "profile:date_of_birth" && dobOnFile),
  ).map((u) => ({
    ask: u.ask,
    label: u.label,
    postings: 0,
    releases: 0,
    measured: false,
    atLeast: true,
    answeredSincePass: false,
    universal: true,
  }));
  return [...items, ...more];
}

export async function readFoundation(db: Db): Promise<FoundationState> {
  const { data, error } = await db.from("resolve_passes").select("source, at, detail").limit(2);
  if (error) return { ready: false, at: null, items: [] };
  const rows = ((data ?? []) as { at?: string | null; detail?: { foundation?: unknown } | null }[])
    .filter((r) => r?.detail && Array.isArray(r.detail.foundation) && r.at)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const newest = rows[0];
  const answered = await answeredAt(db).catch(() => new Map<string, number>());
  let dobOnFile = false;
  // Unread, the owner's default stands (most members said nothing): the history is taken as settled.
  let historySettled = true;
  try {
    const { data: prof } = await db
      .from("profile")
      .select("date_of_birth, standing_answers")
      .limit(1)
      .maybeSingle();
    const row = (prof ?? null) as { date_of_birth?: unknown; standing_answers?: unknown } | null;
    dobOnFile = Boolean(String(row?.date_of_birth ?? "").trim());
    const { data: marks } = await db
      .from("review_marks")
      .select("item, state, value")
      .eq("item", "statement:resume_complete")
      .eq("state", "confirmed")
      .limit(1);
    const said = String((marks as { value?: unknown }[] | null)?.[0]?.value ?? "").trim();
    const statements: Record<string, string> = /^y/i.test(said)
      ? { resume_complete: "Yes" }
      : /^n/i.test(said)
        ? { resume_complete: "No" }
        : {};
    historySettled = confirmedHistory({ standing_answers: row?.standing_answers ?? null }, statements) !== null;
  } catch {
    dobOnFile = false;
  }
  const asked = (items: FoundationItem[]) =>
    items.filter((i) => foundationAsked(i.ask, { dobOnFile, historySettled }));
  if (!newest) return { ready: true, at: null, items: asked(withUniversal([], answered, dobOnFile)) };
  return {
    ready: true,
    at: String(newest.at),
    items: asked(
      withUniversal(
        foundationItems(newest.detail?.foundation, answered, String(newest.at)),
        answered,
        dobOnFile,
      ),
    ),
  };
}
