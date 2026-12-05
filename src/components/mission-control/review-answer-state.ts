import type { ResolveItem } from "@/lib/resolveall.server";
import { timesLabel } from "@/lib/availability-input";
import type { WorkAvailability } from "@/lib/workavailability";

export const REVIEW_LAYERS = ["yours", "researchable", "recognition", "form execution", "external"] as const;
export type ReviewLayer = (typeof REVIEW_LAYERS)[number];
export type ItemSaveStatus = "idle" | "saving" | "saved" | "failed";

export function reviewLayer(layer: string): ReviewLayer {
  return REVIEW_LAYERS.find((value) => value === layer) ?? "yours";
}

export function groupRemaining(items: ResolveItem[]) {
  return REVIEW_LAYERS.map((layer) => ({ layer, items: items.filter((item) => reviewLayer(item.layer) === layer) }));
}

export function needsAttentionResolveItems(items: ResolveItem[]): ResolveItem[] {
  return items.filter((item) => reviewLayer(item.layer) === "yours" && item.answeredSincePass !== true);
}

export function handlingResolveItems(items: ResolveItem[]): ResolveItem[] {
  return items.filter((item) => reviewLayer(item.layer) !== "yours" || item.answeredSincePass === true);
}

export function handlingStatusLabel(item: ResolveItem): string {
  if (item.answeredSincePass === true) return "Applying your answer";
  switch (reviewLayer(item.layer)) {
    case "researchable":
      return "Researching";
    case "recognition":
      return "Reading the form again";
    case "form execution":
      return "Fixing the form step";
    case "external":
      return "Waiting on the employer's site";
    default:
      return "Reading the form again";
  }
}

export function isStandingConsent(key: string, kind: string): boolean {
  return kind === "ack" || key === "ai_screening" || key === "future_roles";
}

export function formatSavedDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString();
}

export function formatAvailabilitySummary(a: WorkAvailability | null | undefined): string {
  if (!a) return "Confirmed";
  const parts: string[] = [];
  if (a.days?.length) parts.push(a.days.map((d) => d.slice(0, 1).toUpperCase() + d.slice(1)).join(", "));
  if (a.shifts?.length) parts.push(a.shifts.join(", "));
  if (a.hours?.min != null || a.hours?.max != null) {
    const min = a.hours?.min != null ? String(a.hours.min) : "";
    const max = a.hours?.max != null ? String(a.hours.max) : "";
    parts.push(min && max ? `${min}–${max} hrs/wk` : `${min || max} hrs/wk`);
  }
  const times = timesLabel(a.times);
  if (times) parts.push(times);
  if (a.travel) parts.push(`travel: ${a.travel}`);
  return parts.length ? parts.join(" · ") : "Confirmed";
}

export function relativeAnswer(employers: string, choice: "none" | "unsure" | null) {
  if (!choice) return { error: "Choose None that I know of or Not sure before saving." };
  const names = employers.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  const text = names.length ? `${choice} other: ${names.join("; ")}` : choice;
  return text.length > 400 ? { error: "This answer is over 400 characters. Shorten the employer list before saving." } : { text };
}

export function relativeDraft(value: string | null): { choice: "none" | "unsure" | null; employers: string } {
  const match = /^(none|unsure)(?: other: (.*))?$/.exec(value ?? "");
  const choice = match?.[1] === "none" ? "none" : match?.[1] === "unsure" ? "unsure" : null;
  return { choice, employers: match ? (match[2] ?? "").split("; ").join("\n") : (value ?? "") };
}