/**
 * livesin.mjs: where the person lives, asked against a list of states or of the United States (Operation Assurance,
 * agent REC: the last of the applier's own readings moved into the one engine; plainrules.mjs calls it, so the
 * Resolve All pass and the applier read it the same way).
 *
 * "Do you live in any of the following states: ..." is the form's own list against the state on the person's
 * profile: answered only when the list is in the text given and the state on file is one this can name. State codes
 * count only as capitals (or where nearly every word of the list is one), so the text is wanted as the form wrote
 * it. "Do you reside in the US?": a state on file that is one of the fifty (or the District) says yes; anything else
 * on file leaves it to the person. Pure.
 */
export const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee",
  TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico",
};

const WORD_CODES = new Set(["OR", "IN", "ME", "OK", "HI", "AS", "ID", "LA", "MA", "PA", "DE", "OH", "AL"]);

export function livesInListedState(label, p) {
  // "Do you reside in the US?" A state on file that is one of the fifty (or
  // the District) says yes; anything else on file leaves it to the owner.
  if (/\b(do you|are you)\b[^?]{0,30}\b(live|reside|residing|located|based)\b[^?]{0,20}\b(in|within) the (u\.?s\.?a?\.?|united states)( of america)?\s*\*?\s*(\?|$)/i.test(String(label).trim().split(/\?/)[0] + "?")) {
    const st = String(p?.state ?? "").trim();
    const known = STATE_NAMES[st.toUpperCase()] || Object.values(STATE_NAMES).some((n) => n.toLowerCase() === st.toLowerCase());
    return known ? "Yes" : null;
  }
  if (!/\b(live|reside|residing|resident|located)\b[^?]{0,40}\bfollowing (states|locations)\b/i.test(String(label))) return null;
  const tail = String(label).split(/following (?:states|locations)/i)[1] ?? "";
  const mine = String(p?.state ?? "").trim();
  const code = STATE_NAMES[mine.toUpperCase()]
    ? mine.toUpperCase()
    : Object.keys(STATE_NAMES).find((k) => STATE_NAMES[k].toLowerCase() === mine.toLowerCase());
  if (!code) return null;
  // A list written small — "az, fl, ga, id" — is still a list of codes when
  // nearly every word in it is one.
  const words = tail.split(/[^A-Za-z]+/).filter(Boolean);
  const codes = words.filter((w) => w.length === 2 && STATE_NAMES[w.toUpperCase()]).map((w) => w.toUpperCase());
  const codeList = codes.length >= 3 && codes.length >= words.length * 0.7;
  // asr/rec (review): names longest first and taken out as they are found, so "West Virginia" is never also
  // "Virginia" and "Washington, D.C." never the state; then the codes in what is left.
  let left = tail.replace(/\bwashington,?\s*d\.?\s*c\.?/gi, " DC ");
  const named = new Set();
  for (const k of Object.keys(STATE_NAMES).sort((a, b) => STATE_NAMES[b].length - STATE_NAMES[a].length)) {
    const re = new RegExp(`\\b${STATE_NAMES[k]}\\b`, "gi");
    if (re.test(left)) { named.add(k); left = left.replace(re, " "); }
  }
  const listed = Object.keys(STATE_NAMES).filter((k) => named.has(k) || new RegExp(`\\b${k}\\b`).test(left) || (codeList && codes.includes(k)));
  // A code that is also a word ("OR", "IN", "ME", "OK", "HI"): the person's own state is taken as listed only where
  // it stands as an item of the list (between commas, slashes or the ends), or by its name; otherwise it is theirs to say.
  if (WORD_CODES.has(code) && listed.includes(code) && !named.has(code) && !new RegExp(`(?:^|[,;/:(])\\s*${code}\\s*(?:[,;/)?.]|$)`, "i").test(left.trim())) return null;
  return listed.length ? (listed.includes(code) ? "Yes" : "No") : null;
}
