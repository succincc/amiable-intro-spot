/**
 * The owner's base answers (5 Dec 2026). The bot writes most written questions itself, tailored to the posting
 * and the person's record (prose.mjs). What is left over, the written question nothing could answer that would
 * otherwise go to the person's Questions page or stop the application, gets one of these instead: the owner's
 * own wording as the base, tailored to the posting (the role, the employer) and to the person (a passage from
 * their record, already checked by prose.mjs, where one can be written).
 *
 * The owner's model answer, for "Why are you leaving your current position?" and every question like it:
 *   "I came across this opportunity and was immediately drawn to the position and what the company has to offer.
 *    After reviewing the role in greater detail, I found it particularly interesting and believe it could be an
 *    excellent long-term fit, offering meaningful opportunities for professional growth, development, and
 *    contribution to the organization."
 *
 * Only for a question asked in words. Never for a fact only the person has (pay, dates, availability, work rights,
 * self-identification, history with the law, references, contact details, schooling, numbers): those are answered
 * from the record or not at all. Pure: nothing read, nothing printed.
 */

/** Facts and personal matters a base answer never speaks to. */
const NOT_BASIS =
  /\b(salary|pay\b|pay rate|compensation|wage|hourly|\$|start date|when (can|could|would) you (start|begin)|available to (start|begin|work)|availability|notice period|sponsor\w*|visa|authori[sz]\w*|citizen\w*|green card|disabilit\w*|veteran|race|ethnic\w*|gender|pronouns?|sexual|criminal|convict\w*|arrest\w*|felon\w*|offen[cs]e|social security|ssn|date of birth|birth ?date|\bage\b|how old|references?|referr\w*|who referred|how did you (hear|find|learn)|how many|number of|years of (experience|service)|gpa|grade point|licen[cs]e|certif\w*|degree|diploma|school|university|college|major|address|city|state|zip|postal|phone|e-?mail|linkedin|website|url|portfolio|github|\bname\b|signature|initials|\bdate\b|\bhours\b|shifts?|schedule|weekends?|overtime|travel|relocat\w*|commute|current (employer|title|company|manager)|most recent (employer|title|company)|languages?|hobb(y|ies)|fun fact|outside (of )?work|favou?rite|personal life|family|religio\w*|union|non-?compete|agreement|consent|acknowledg\w*|certify|attest|nationality|countr(y|ies)|count(y|ies)|locations?|regions?|cities|areas? of interest|department|requisition|job (id|number|code)|employee (id|number)|which (store|location|position|role|shift|department|office|site)|select|choose|yes or no|yes\/no|y\/n|true or false|skills?|software|tools?|equipment|title)\b/i;

/** A question answered yes or no ("Do you have reliable transportation?"): never a paragraph. */
const YES_NO = /^(do|does|did|are|is|was|were|have|has|had|can|could|will|would|may|should|shall)\s+(you|your|we|there|this|the)\b/i;

/** A question asked in words: what a base answer may answer. */
const ASKED_IN_WORDS =
  /^(why\b|how (?!many|much|long|old|did you (hear|find|learn))|what (interests|excites|attracts|motivates|draws|makes|do you (know|like|hope|want|bring|enjoy|value|look)|would you (bring|like|contribute)|are your (goals|strengths|career)|is your (greatest|biggest|ideal|motivation|reason))|describe\b|tell (us|me)\b|explain\b|share\b|in your own words|discuss\b|summari[sz]e\b|where do you see)|\b(anything else|additional information|interest(s|ed)? you|drawn to|attract(s|ed)? you|motivat\w*|excite[sd]? you|stand out|fit for|good fit|great fit|strong (fit|candidate)|leaving|left your|looking for a new|career goals?|aspirations?|weakness\w*|areas? (of|for) (improvement|growth|development)|a time (when|you)|an example|situation)\b/i;

const FAMILIES = [
  ["growth", /weakness\w*|areas? (of|for) (improvement|growth|development)|improve (on|upon)|work(ing)? on (yourself|improving)|feedback/i],
  ["situation", /a time (when|you)|an example|describe a (situation|time|challenge)|how (do|would|did) you (handle|deal|approach|manage|prioriti[sz]e|resolve)|difficult (customer|situation|coworker|co-worker)|conflict|disagree\w*|mistake|fail\w*|challeng\w*|pressure|deadline/i],
  ["goals", /career goals?|aspirations?|where do you see yourself|long[- ]term|next (few|five|5) years|future plans/i],
  ["motivation", /./],
];

/** Which family of base answer a question takes, or null where none may answer it. */
export function basisFamily(question, { multiline = false } = {}) {
  const q = String(question ?? "").replace(/\s+/g, " ").trim();
  if (q.length < 8 || NOT_BASIS.test(q) || YES_NO.test(q)) return null;
  // A single-line box answers in prose only where it plainly asks in words; a text area always does.
  if (!multiline && !ASKED_IN_WORDS.test(q)) return null;
  return FAMILIES.find(([, re]) => re.test(q))[0];
}

const h = (s) => {
  let x = 2166136261;
  for (const c of String(s)) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  return x;
};
const pickOf = (seed) => (slot, bank) => bank[h(`${seed}|${slot}`) % bank.length];
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const tidy = (s) => clean(s).replace(/\s+([,.])/g, "$1").replace(/\.\./g, ".");

/**
 * The owner's base answer for one written question, tailored. Returns { text, family } or null.
 *
 *   question   the question as the form asks it
 *   role       the posting's title ("Retail Sales Associate"), or ""
 *   company    the posting's employer ("Staples"), or ""
 *   tailored   a passage from the person's record for this posting (prose.mjs, already checked), or ""
 *   maxChars   the box's limit, if any
 *   multiline  a text area (true) or a single-line box (false)
 *   seed       anything that differs by person and posting, so two applications do not read the same
 */
export function basisAnswer({ question, role = "", company = "", tailored = "", maxChars = null, multiline = true, seed = "" } = {}) {
  const family = basisFamily(question, { multiline });
  if (!family) return null;
  const pick = pickOf(`${seed}|${clean(question).toLowerCase()}`);
  const R = clean(role);
  const C = clean(company);
  const theRole = R ? `the ${R} position` : "the position";
  const thisRole = R ? `this ${R} role` : "this role";
  const atC = C ? ` at ${C}` : "";
  const coHas = C ? `what ${C} has to offer` : "what the company has to offer";
  const org = C || "the organization";

  const openings = {
    motivation: [
      `I came across this opportunity${atC} and was immediately drawn to ${theRole} and ${coHas}.`,
      `When I came across ${thisRole}${atC}, I was immediately drawn to the position and to ${coHas}.`,
      `This opportunity${atC} stood out to me as soon as I came across it, both for ${theRole} itself and for ${coHas}.`,
    ],
    goals: [
      `My goal is to keep growing in my career, taking on more responsibility over time and building real expertise in my field.`,
      `Over the next few years, I want to keep developing my skills, take on greater responsibility and build a long-term career with a strong organization.`,
    ],
    situation: [
      `When a situation like this comes up, I stay calm, listen carefully and focus on finding a clear, practical solution that works for everyone involved.`,
      `I approach situations like this by staying composed, understanding the full picture first and then working toward a practical solution with the people involved.`,
    ],
    growth: [
      `Like anyone, I always have areas to keep developing, and I make a point of asking for feedback, learning from it quickly and putting it into practice.`,
      `I see feedback as one of the best ways to grow, so I ask for it regularly and focus on applying it right away in my day-to-day work.`,
    ],
  };
  const closings = {
    motivation: [
      `After reviewing the role in greater detail, I found it particularly interesting and believe it could be an excellent long-term fit, offering meaningful opportunities for professional growth, development, and contribution to ${C ? C : "the organization"}.`,
      `Having looked at the role more closely, I believe it could be an excellent long-term fit, with meaningful opportunities to grow, keep developing, and contribute to ${org}.`,
      `The more I read about the role, the more confident I became that it could be an excellent long-term fit, one where I can grow professionally and make a meaningful contribution to ${org}.`,
    ],
    goals: [
      `${C ? `${C} is` : "This is"} the kind of place where I see that happening, and ${thisRole} is a strong next step toward it.`,
      `${cap(thisRole)}${atC} is an excellent fit for that path, with meaningful opportunities for growth and contribution.`,
    ],
    situation: [
      `I would bring that same approach to ${thisRole}${atC}.`,
      `That is the approach I would bring to the team${atC}.`,
    ],
    growth: [
      `That habit has helped me grow steadily, and I would bring the same commitment to development to ${thisRole}${atC}.`,
      `I would bring that same openness to learning to ${thisRole}${atC}.`,
    ],
  };
  const open = tidy(pick("open", openings[family]));
  const close = tidy(pick("close", closings[family]));
  // The person's own passage: its first two sentences, the record speaking for itself, read as one.
  const middle = smooth(String(tailored ?? "").split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 2));
  const tries = [
    [open, middle, close],
    [open, close],
    [open],
  ].map((xs) => xs.filter(Boolean).join(" "));
  const limit = Number(maxChars) > 0 ? Number(maxChars) : null;
  const text = tries.find((t) => t && (!limit || t.length <= limit));
  return text ? { text, family } : null;
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/**
 * Two sentences of the record as one: "I am a Shift Supervisor at Target. I led a team ..." reads "As a Shift
 * Supervisor at Target, I led a team ..."; a resume's "; " between two duties reads ", and ". Pure.
 */
export function smooth(sentences = []) {
  const [a = "", b = ""] = sentences.map(clean);
  const lines = (t) => t.replace(/;\s+(?=[a-z])/g, ", and ");
  const intro = a.match(/^I (?:am|was|have been|worked as|served as) (an? [^.]+? at [^.]+?)\.$/);
  const next = b.match(/^(?:There, )?I (.+)$/);
  if (intro && next) return tidy(lines(`As ${intro[1]}, I ${next[1]}`));
  return tidy(lines([a, b].filter(Boolean).join(" ")));
}

/** A question asking where the person would work or move ("If yes, what are some locations of interest?"). */
const WHERE_ASKED =
  /\b(locations?|cities|areas?|places?|regions?)\s+(of interest|(that )?(you('| a)?re|you would be|you'd be) (interested in|open to|willing to (relocate|move|work)( to| in)?)|(you )?(would|might) (consider|prefer|like))\b|\b(preferred|desired|ideal)\s+(work\s+)?(locations?|cities|areas?|regions?)\b|\b(what|which)\s+(locations?|cities|areas?|regions?)\s+(would|are|do|might)\s+you\b|\bwhere (would|are) you( be)? (willing|open|interested|like) to (relocate|move|work)\b/i;

/**
 * The person's own answer to where they would work (6 Dec 2026, a beta tester's Workday form: "If yes, what are some
 * locations of interest?", after relocation was answered Yes from the record, was given a paragraph of motivation):
 * their own town and the posting's town, both on the record. Null for any other question, or with neither town known.
 * Pure.
 */
export function locationsOfInterest(question, { city = "", state = "", postingLocation = "" } = {}) {
  const q = clean(question);
  if (!q || !WHERE_ASKED.test(q)) return null;
  const home = [clean(city), clean(state)].filter(Boolean).join(", ");
  const there = clean(postingLocation).replace(/\s*\((remote|hybrid|on-?site)\)\s*$/i, "").replace(/;.*$/, "");
  const towns = [];
  for (const t of [there, home]) {
    if (!t || /^(remote|anywhere|multiple locations?|various|united states|usa?|us)$/i.test(t)) continue;
    if (!towns.some((x) => x.toLowerCase() === t.toLowerCase())) towns.push(t);
  }
  if (!towns.length) return null;
  return towns.length === 1 ? `${towns[0]} and the surrounding area` : `${towns[0]}; ${towns[1]} and the surrounding area`;
}
