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
    .sort((a, b) => b.releases - a.releases || b.postings - a.postings);
}

export async function readFoundation(db: Db): Promise<FoundationState> {
  const { data, error } = await db.from("resolve_passes").select("source, at, detail").limit(2);
  if (error) return { ready: false, at: null, items: [] };
  const rows = ((data ?? []) as { at?: string | null; detail?: { foundation?: unknown } | null }[])
    .filter((r) => r?.detail && Array.isArray(r.detail.foundation) && r.at)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const newest = rows[0];
  if (!newest) return { ready: true, at: null, items: [] };
  const answered = await answeredAt(db).catch(() => new Map<string, number>());
  return {
    ready: true,
    at: String(newest.at),
    items: foundationItems(newest.detail?.foundation, answered, String(newest.at)),
  };
}
