import type { ResolveItem } from "@/lib/resolveall.server";

export const REVIEW_LAYERS = ["yours", "researchable", "recognition", "form execution", "external"] as const;
export type ReviewLayer = (typeof REVIEW_LAYERS)[number];

export function reviewLayer(layer: string): ReviewLayer {
  return REVIEW_LAYERS.find((value) => value === layer) ?? "yours";
}

export function groupRemaining(items: ResolveItem[]) {
  return REVIEW_LAYERS.map((layer) => ({ layer, items: items.filter((item) => reviewLayer(item.layer) === layer) }));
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