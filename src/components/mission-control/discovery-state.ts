export function discoveryFieldMap(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text.trim() || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Field map must be a JSON object.");
  return value as Record<string, unknown>;
}
export function validateDiscoverySource(url: string, label: string) {
  if (!url.startsWith("https://")) throw new Error("URL must start with https://.");
  if (label.length > 120) throw new Error("Label must be 120 characters or fewer.");
}
export type DiscoveryRound = { mode: string; by_source: unknown; systems: unknown; unfamiliar: unknown };
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export const DISCOVERY_COLUMNS = ["listed", "listed_out", "eligible", "merged", "held", "qualified", "saved"] as const;
export function sumDiscovery(rounds: DiscoveryRound[]) {
  const sources: Record<string, Record<string, number>> = {};
  const systems: Record<string, number> = {};
  const unfamiliar: Record<string, number> = {};
  for (const round of rounds) {
    for (const [key, value] of Object.entries(object(round.by_source))) {
      const target = sources[key] ??= {};
      for (const column of DISCOVERY_COLUMNS) target[column] = (target[column] ?? 0) + (Number(object(value)[column]) || 0);
    }
    for (const [target, values] of [[systems, round.systems], [unfamiliar, round.unfamiliar]] as const) {
      for (const [key, value] of Object.entries(object(values))) target[key] = (target[key] ?? 0) + (Number(value) || 0);
    }
  }
  const top = (values: Record<string, number>) => Object.entries(values).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return { sources, systems: top(systems), unfamiliar: top(unfamiliar), reportOnly: rounds.some((round) => round.mode === "report") };
}