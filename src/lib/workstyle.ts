// The member's own work style (workstyle.mjs, the engine's copy: unit.mjs keeps the two lists equal). About 40
// quick "Me / Not Me" taps, kept as the dated standing answer work_style, so personality questionnaires are answered
// the way the member describes themselves (owner, 5 Dec 2026). Pure.

export const WORK_STYLE = "work_style";
export type Rating = "me" | "not_me";

export const TRAITS: Array<[string, string]> = [
  ["organized", "Organized"],
  ["plans_ahead", "Plans ahead"],
  ["detail", "Detail-oriented"],
  ["disciplined", "Disciplined"],
  ["persistent", "Sticks with things"],
  ["rule_follower", "Follows the rules"],
  ["practical", "Practical"],
  ["hands_on", "Hands-on"],
  ["spontaneous", "Spontaneous"],
  ["flexible", "Flexible"],
  ["adventurous", "Adventurous"],
  ["risk_taker", "Takes risks"],
  ["cautious", "Cautious"],
  ["curious", "Curious"],
  ["creative", "Creative"],
  ["big_picture", "Big-picture thinker"],
  ["analytical", "Analytical"],
  ["outgoing", "Outgoing"],
  ["talkative", "Talkative"],
  ["reserved", "Reserved"],
  ["works_alone", "Likes working alone"],
  ["team_player", "Team player"],
  ["leader", "Takes the lead"],
  ["competitive", "Competitive"],
  ["ambitious", "Ambitious"],
  ["energetic", "Energetic"],
  ["relaxed", "Relaxed"],
  ["calm", "Calm under pressure"],
  ["worrier", "Worries a lot"],
  ["optimistic", "Optimistic"],
  ["patient", "Patient"],
  ["empathetic", "Caring"],
  ["helpful", "Helpful"],
  ["diplomatic", "Diplomatic"],
  ["direct", "Direct"],
  ["independent", "Independent"],
  ["traditional", "Traditional"],
  ["easygoing", "Easygoing"],
  ["confident", "Confident"],
  ["humble", "Humble"],
];

/**
 * The owner's default (6 Dec 2026: "All positive ones / looks good should be selected as me"): every trait an employer
 * reads well is "me", the rest "not me" (workstyle.mjs OWNER_DEFAULT). The member's own taps always win.
 */
const NOT_ME_BY_DEFAULT = new Set(["spontaneous", "adventurous", "risk_taker", "cautious", "talkative", "reserved", "works_alone", "relaxed", "worrier", "traditional"]);
export const OWNER_DEFAULT: Record<string, Rating> = Object.fromEntries(TRAITS.map(([k]) => [k, NOT_ME_BY_DEFAULT.has(k) ? "not_me" : "me"])) as Record<string, Rating>;

/** The ratings as the member sees them: their own taps over the owner's default. */
export function ratingsWithDefault(profile: Record<string, unknown> | null | undefined): Record<string, Rating> {
  return { ...OWNER_DEFAULT, ...ratingsOf(profile) };
}

/** Enough of it to answer by: at least this many traits rated (workstyle.mjs workStyleOf). */
export const WORK_STYLE_MIN = 25;

/** The member's ratings as kept, or an empty map. */
export function ratingsOf(profile: Record<string, unknown> | null | undefined): Record<string, Rating> {
  const raw = (profile?.["standing_answers"] ?? null) as Record<string, unknown> | null;
  const e = raw && typeof raw === "object" ? (raw[WORK_STYLE] as { value?: unknown } | undefined) : undefined;
  const v = e && typeof e === "object" ? e.value : null;
  const out: Record<string, Rating> = {};
  if (v && typeof v === "object") for (const [k] of TRAITS) { const r = (v as Record<string, unknown>)[k]; if (r === "me" || r === "not_me") out[k] = r; }
  return out;
}

/** The standing answers with the member's work style set (dated now), every other answer kept. */
export function withWorkStyle(standing: unknown, ratings: Record<string, Rating>, at = new Date().toISOString()): Record<string, unknown> {
  const base = standing && typeof standing === "object" && !Array.isArray(standing) ? { ...(standing as Record<string, unknown>) } : {};
  const kept: Record<string, Rating> = {};
  for (const [k] of TRAITS) if (ratings[k] === "me" || ratings[k] === "not_me") kept[k] = ratings[k];
  base[WORK_STYLE] = { value: kept, at };
  return base;
}
