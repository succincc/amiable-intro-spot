export function discoveryFieldMap(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text.trim() || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Field map must be a JSON object.");
  return value as Record<string, unknown>;
}
export function validateDiscoverySource(url: string, label: string) {
  if (!url.startsWith("https://")) throw new Error("URL must start with https://.");
  if (label.length > 120) throw new Error("Label must be 120 characters or fewer.");
}
const BLOCKED_DISCOVERY_HOSTS = ["governmentjobs.com", "schooljobs.com", "linkedin.com", "indeed.com", "ziprecruiter.com", "monster.com", "glassdoor.com"] as const;
export function isBlockedDiscoveryHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    return BLOCKED_DISCOVERY_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}
export type DiscoveryRound = { started_at?: string; mode: string; by_source: unknown; systems: unknown; unfamiliar: unknown };
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export const DISCOVERY_COLUMNS = [
  { key: "postings", label: "Found" },
  { key: "dup_source", label: "Already from another source" },
  { key: "dup_round", label: "Same job twice" },
  { key: "dup_own", label: "Ours already" },
  { key: "additional", label: "Additional" },
  { key: "additional_eligible", label: "Additional and eligible" },
  { key: "saved", label: "Saved" },
] as const;
export function sumDiscovery(rounds: DiscoveryRound[]) {
  const sources: Record<string, Record<string, number>> = {};
  const modes: Record<string, "save" | "report"> = {};
  const ages: Record<string, number[]> = {};
  const systems: Record<string, number> = {};
  const unfamiliar: Record<string, number> = {};
  let stoppedEarly = false;
  for (const round of rounds) {
    const bySource = object(round.by_source);
    if (bySource["stopped"]) stoppedEarly = true;
    for (const [key, value] of Object.entries(bySource)) {
      if (key === "stopped") continue;
      const entry = object(value);
      const target = sources[key] ??= {};
      for (const column of DISCOVERY_COLUMNS) target[column.key] = (target[column.key] ?? 0) + (Number(entry[column.key]) || 0);
      modes[key] = entry["mode"] === "save" ? "save" : "report";
      const rawAge = entry["age_h"];
      if (typeof rawAge === "number" && Number.isFinite(rawAge)) {
        (ages[key] ??= []).push(rawAge);
      }
    }
    for (const [target, values] of [[systems, round.systems], [unfamiliar, round.unfamiliar]] as const) {
      for (const [key, value] of Object.entries(object(values))) target[key] = (target[key] ?? 0) + (Number(value) || 0);
    }
  }
  const ageMedianH: Record<string, number | null> = {};
  for (const key of Object.keys(sources)) {
    const list = ages[key];
    if (!list || list.length === 0) {
      ageMedianH[key] = null;
      continue;
    }
    const sorted = [...list].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 === 1
      ? (sorted[mid] ?? 0)
      : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
    ageMedianH[key] = Math.round(median);
  }
  const top = (values: Record<string, number>) => Object.entries(values).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return { sources, modes, ageMedianH, stoppedEarly, systems: top(systems), unfamiliar: top(unfamiliar) };
}