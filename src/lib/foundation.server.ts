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
import { STANDING } from "@/lib/standing";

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
export const UNIVERSAL_FOUNDATION: { ask: string; label: string }[] = [
  {
    ask: "standing:unlisted_employers",
    label:
      'Your resume plus the employers you list here are every employer you have ever worked for. List each employer that is NOT on your resume, or say "none" (your resume lists them all), or "unsure".',
  },
  {
    ask: "statement:resume_complete",
    label:
      "Does your work history list every employer you have ever worked for (as an employee, contractor, consultant, temporary or contingent worker, or intern), up to today?",
  },
  {
    ask: "standing:relative_employers",
    label:
      "Where does a relative or a member of your household work now, as far as you know? (a list, or none, or unsure)",
  },
  {
    ask: "standing:relative_former_employers",
    label:
      "Where did a relative or a member of your household work in the past, as far as you know? (a list, or none, or unsure)",
  },
  {
    ask: "standing:contact_employers",
    label:
      "Where do your friends or personal or professional contacts work now, as far as you know? (a list, or none, or unsure)",
  },
  {
    ask: "profile:date_of_birth",
    label:
      "Your date of birth (optional; kept private; never typed into a form: used only to answer age questions yes or no, or by age range)",
  },
];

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
  try {
    const { data: prof } = await db.from("profile").select("date_of_birth").limit(1).maybeSingle();
    dobOnFile = Boolean(
      String((prof as { date_of_birth?: unknown } | null)?.date_of_birth ?? "").trim(),
    );
  } catch {
    dobOnFile = false;
  }
  if (!newest) return { ready: true, at: null, items: withUniversal([], answered, dobOnFile) };
  return {
    ready: true,
    at: String(newest.at),
    items: withUniversal(
      foundationItems(newest.detail?.foundation, answered, String(newest.at)),
      answered,
      dobOnFile,
    ),
  };
}
