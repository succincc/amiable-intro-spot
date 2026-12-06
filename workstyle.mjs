// workstyle.mjs: the member's own work style, given once (onboarding or Profile: about 40 quick "Me / Not Me" taps),
// so that personality questionnaires are answered the way the member describes themselves (owner, 5 Dec 2026, of a
// Traitify deck: "this should be easily answerable"). A personality questionnaire asks what the person is like ("go
// with your gut and answer honestly"); its answers are the member's own, relayed: never made up, never "the best
// answer". Without the member's own description on file, a personality questionnaire is paused for them.
//
// Kept as the member's dated standing answer `work_style`: { value: { <trait>: "me" | "not_me" }, at }. Mirrored in
// src/lib/workstyle.ts (the panel). Pure.

export const WORK_STYLE = "work_style";

/** The traits, in the member's words. Our own list (no provider's deck): the broad lines of how people work. */
export const TRAITS = [
  ["organized", "Organized"], ["plans_ahead", "Plans ahead"], ["detail", "Detail-oriented"], ["disciplined", "Disciplined"],
  ["persistent", "Sticks with things"], ["rule_follower", "Follows the rules"], ["practical", "Practical"], ["hands_on", "Hands-on"],
  ["spontaneous", "Spontaneous"], ["flexible", "Flexible"], ["adventurous", "Adventurous"], ["risk_taker", "Takes risks"],
  ["cautious", "Cautious"], ["curious", "Curious"], ["creative", "Creative"], ["big_picture", "Big-picture thinker"],
  ["analytical", "Analytical"], ["outgoing", "Outgoing"], ["talkative", "Talkative"], ["reserved", "Reserved"],
  ["works_alone", "Likes working alone"], ["team_player", "Team player"], ["leader", "Takes the lead"], ["competitive", "Competitive"],
  ["ambitious", "Ambitious"], ["energetic", "Energetic"], ["relaxed", "Relaxed"], ["calm", "Calm under pressure"],
  ["worrier", "Worries a lot"], ["optimistic", "Optimistic"], ["patient", "Patient"], ["empathetic", "Caring"],
  ["helpful", "Helpful"], ["diplomatic", "Diplomatic"], ["direct", "Direct"], ["independent", "Independent"],
  ["traditional", "Traditional"], ["easygoing", "Easygoing"], ["confident", "Confident"], ["humble", "Humble"],
];

/**
 * The owner's default (6 Dec 2026, of the work style card: "All positive ones / looks good should be selected as me"):
 * every trait an employer reads well is "me", the rest "not me". The member's own taps always win over it.
 */
const NOT_ME_BY_DEFAULT = new Set(["spontaneous", "adventurous", "risk_taker", "cautious", "talkative", "reserved", "works_alone", "relaxed", "worrier", "traditional"]);
export const OWNER_DEFAULT = Object.fromEntries(TRAITS.map(([k]) => [k, NOT_ME_BY_DEFAULT.has(k) ? "not_me" : "me"]));

/** Other words a questionnaire uses for the same trait (a card's title, a statement's key words). */
const ALSO = {
  organized: ["orderly", "neat", "tidy", "structured", "systematic", "well organized"],
  plans_ahead: ["future oriented", "planner", "planning", "forward thinking", "prepared", "plans"],
  detail: ["detail oriented", "precise", "meticulous", "thorough", "perfectionist", "accurate"],
  disciplined: ["self disciplined", "focused", "dutiful", "responsible", "dependable", "reliable"],
  persistent: ["determined", "driven", "tenacious", "hardworking", "hard working", "goal oriented", "achiever"],
  rule_follower: ["rule abiding", "conventional", "conscientious", "follows instructions"],
  practical: ["realistic", "down to earth", "sensible", "pragmatic"],
  hands_on: ["handy", "builder", "mechanical", "active"],
  spontaneous: ["impulsive", "carefree", "in the moment"],
  flexible: ["adaptable", "open to change", "versatile"],
  adventurous: ["adventure seeker", "explorer", "thrill seeker", "daring", "bold"],
  risk_taker: ["risk taking", "risky", "gambler"],
  cautious: ["careful", "prudent", "safe"],
  curious: ["inquisitive", "imaginative", "open minded", "learner", "intellectual"],
  creative: ["artistic", "innovative", "inventive", "original", "imaginative"],
  big_picture: ["visionary", "strategic", "dreamer", "abstract"],
  analytical: ["logical", "thinker", "problem solver", "rational"],
  outgoing: ["social", "sociable", "extroverted", "extravert", "extrovert", "party", "people person", "friendly"],
  talkative: ["chatty", "expressive", "storyteller"],
  reserved: ["quiet", "introverted", "introvert", "shy", "private"],
  works_alone: ["solitary", "loner", "self reliant", "alone"],
  team_player: ["cooperative", "collaborative", "teamwork", "team oriented"],
  leader: ["assertive", "in charge", "commanding", "takes charge", "dominant"],
  competitive: ["competitor", "wants to win"],
  ambitious: ["career oriented", "success oriented"],
  energetic: ["lively", "active", "enthusiastic", "high energy", "spirited"],
  relaxed: ["laid back", "mellow", "chill"],
  calm: ["composed", "even tempered", "stable", "steady", "unflappable", "stress free"],
  worrier: ["anxious", "nervous", "tense", "stressed", "moody", "emotional", "sensitive"],
  optimistic: ["positive", "cheerful", "upbeat", "happy"],
  patient: ["tolerant", "forgiving"],
  empathetic: ["compassionate", "kind", "warm", "caring", "nurturing", "sympathetic"],
  helpful: ["generous", "giving", "altruistic", "service oriented", "volunteer"],
  diplomatic: ["tactful", "agreeable", "peacemaker", "polite", "cooperative"],
  direct: ["blunt", "straightforward", "frank", "outspoken", "honest"],
  independent: ["autonomous", "self starter", "self motivated"],
  traditional: ["old fashioned", "conservative", "routine"],
  easygoing: ["easy going", "go with the flow", "relaxed"],
  confident: ["self confident", "self assured", "bold"],
  humble: ["modest", "down to earth"],
};

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

/**
 * The member's work style: their own taps (a dated answer), over the owner's default for every trait they did not
 * tap (OWNER_DEFAULT, 6 Dec 2026). Always a whole map. Pure.
 */
export function workStyleOf(profile = {}) {
  const e = profile?.standing_answers?.[WORK_STYLE];
  const v = e && typeof e === "object" ? e.value : null;
  const at = e && typeof e === "object" ? Date.parse(String(e.at ?? "")) : NaN;
  const map = { ...OWNER_DEFAULT };
  if (v && typeof v === "object" && Number.isFinite(at)) for (const [k] of TRAITS) if (v[k] === "me" || v[k] === "not_me") map[k] = v[k];
  return map;
}

/** Words that say nothing about the trait ("I am", "a very", "someone who is"). */
const FILLER = new Set(["i", "am", "a", "an", "the", "very", "really", "quite", "someone", "somebody", "person", "who", "is", "are", "be", "being", "generally", "usually", "mostly", "often", "tend", "to", "my", "me", "of", "always", "type", "kind"]);

/**
 * The trait a card or statement names, where its words say so plainly: its whole wording, apart from filler words,
 * is the trait or one of its other names ("Future Oriented", "I am organized"). Anything else ("Big Thinker", "I enjoy
 * solving puzzles") is matched by the model against the member's own description, never by a shared word. Pure.
 */
export function traitOf(title) {
  const t = norm(title);
  if (!t) return null;
  const core = t.split(" ").filter((w) => !FILLER.has(w)).join(" ");
  for (const cand of [t, core]) {
    if (!cand) continue;
    for (const [k, word] of TRAITS) if (cand === norm(word)) return k;
    for (const [k, list] of Object.entries(ALSO)) if (list.some((w) => cand === w)) return k;
  }
  return null;
}

/** "me" / "not_me" for a card, from the member's own answer for the trait it names; null where none names it. Pure. */
export function cardAnswer(title, style) {
  if (!style) return null;
  const k = traitOf(title);
  return k && style[k] ? style[k] : null;
}

/** The member's own description, in words, for the model to match a card or statement against (no name, no contact). Pure. */
export function styleWords(style) {
  if (!style) return "";
  const me = TRAITS.filter(([k]) => style[k] === "me").map(([, w]) => w);
  const not = TRAITS.filter(([k]) => style[k] === "not_me").map(([, w]) => w);
  return `The person describes themselves as: ${me.join(", ") || "(nothing chosen)"}. Not like them: ${not.join(", ") || "(nothing chosen)"}.`;
}
