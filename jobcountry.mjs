/**
 * jobcountry.mjs: "the country where this job is based" is the posting's country (agent QZERO, 3 Dec 2026; production
 * resolve run 47087550507: "are you legally eligible for employment in the country where this job is based?").
 *
 * The person's confirmed work facts are U.S. facts. A question that names no country but "the country where this job /
 * role / position is located / based" asks about the posting's country: read as the United States only where the
 * posting's own location is plainly a U.S. place (", NJ", "United States", "USA"); anywhere else, or no location, the
 * question is left as it is (and stays the person's). Pure.
 */
const PHRASE = /\b(?:in |to )?the country (?:where|in which) (?:this|the) (?:job|role|position|work) (?:is|will be) (?:located|based|performed)\b|\b(?:in |to )?(?:the|this) country(?: and (?:the|this) (?:position|job|role))? (?:(?:to|for|in) which |where |that )?you(?: are|'re| re) applying(?: to| for)?\b/i;
export const US_PLACE = /,\s*(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b(?!\s*,?\s*(canada|mexico|australia|india))|\bunited states\b|\busa\b|\bu\.s\.a?\.?(?![a-z])/i;

/** `question` with the job's country named as the United States where the posting is plainly in the U.S.; unchanged otherwise. */
export function jobCountryUS(question, posting = null) {
  const q = String(question ?? "");
  if (!PHRASE.test(q) || !US_PLACE.test(String(posting?.location ?? ""))) return q;
  return q.replace(PHRASE, (m) => `${/^\s*to /i.test(m) ? "to " : /^\s*in /i.test(m) ? "in " : ""}the United States`);
}

const ELSEWHERE = /\b(canada|mexico|united kingdom|england|scotland|wales|ireland|germany|france|spain|italy|netherlands|poland|portugal|sweden|india|philippines|australia|new zealand|singapore|japan|china|brazil|argentina|colombia|israel|south africa|uae|united arab emirates)\b/i;
/** Whether the question asks of "the country where this job is based" and the posting is plainly outside the U.S. */
export function jobCountryElsewhere(question, posting = null) {
  const loc = String(posting?.location ?? "");
  return PHRASE.test(String(question ?? "")) && ELSEWHERE.test(loc) && !/\bunited states\b|\busa\b/i.test(loc);
}

/** Whether the posting's own location is plainly outside the U.S. (no question needed). */
export const postingElsewhere = (posting = null) => { const loc = String(posting?.location ?? ""); return ELSEWHERE.test(loc) && !/\bunited states\b|\busa\b/i.test(loc); };
