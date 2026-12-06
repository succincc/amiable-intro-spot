/**
 * The person's own LinkedIn profile link, as written on their own resume (5 Dec 2026: a required "LinkedIn profile"
 * field stopped ~300 applications in one night for people who had not typed the link in Settings while their resume
 * carried it). Only a linkedin.com/in/ address the resume itself shows; nothing is looked up or made up. Pure.
 */
const IN = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([A-Za-z0-9\-_%]{3,100})\/?/i;

/** The link in canonical form (https://www.linkedin.com/in/<name>), or "" where the text carries none. */
export function linkedinFrom(text) {
  const m = String(text ?? "").match(IN);
  return m ? `https://www.linkedin.com/in/${m[1]}` : "";
}

/** The profile with its LinkedIn link filled from its own resume where it has none; otherwise unchanged. */
export function withResumeLinkedin(profile) {
  if (!profile || String(profile.linkedin_url ?? "").trim()) return profile;
  const link = linkedinFrom(profile.resume_text);
  return link ? { ...profile, linkedin_url: link } : profile;
}

/**
 * The owner's rule (5 Dec 2026, after ~90 applications in one round stopped on a required "LinkedIn profile" box):
 * where the member has no LinkedIn link on file (Settings or their own resume), a box asking for it is answered "N/A",
 * for every member, until they put one in. Never a link made up, never anything looked up.
 */
export const LINKEDIN_NONE = "N/A";
/**
 * The owner's second rule (6 Dec 2026, a beta tester's round: about a dozen applications stopped on a required LinkedIn
 * box that takes only a web address): where a box will not take "N/A" (it is a web-address box, or the form refused
 * "N/A"), "https://linkedin.com" is typed instead. A member's own link always comes first.
 */
export const LINKEDIN_URL_FALLBACK = "https://linkedin.com";

/** The value for a LinkedIn box: "N/A" stays, unless the box takes only a web address or the form refused it. Pure. */
export function linkedinForBox(value, { type = "", refused = false } = {}) {
  return value === LINKEDIN_NONE && (String(type ?? "").toLowerCase() === "url" || refused) ? LINKEDIN_URL_FALLBACK : value;
}

/** Whether a field asks for the person's LinkedIn link: not how they heard of the job, not a yes/no, not a sign-in. Pure. */
export function asksLinkedinLink(label) {
  const l = String(label ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!/linked ?in/.test(l)) return false;
  if (/hear about|heard about|how did you|\bsource\b|referr|\b(sign|log) ?in with|apply with|import|autofill|auto-fill|connect|follow us/.test(l)) return false;
  // "Do you have a LinkedIn profile?", "Yes No": a question with its own answers, not a box for the link.
  if (/^(do|did|are|have|has|would|will|can|is|may)\b/.test(l) || /\b(yes|no)\b/.test(l)) return false;
  return true;
}

/** The person's LinkedIn link for a box that asks for it, or "N/A" where they have none on file; null for any other box. Pure. */
export function linkedinOrNone(profile, label) {
  const own = String(withResumeLinkedin(profile ?? {})?.linkedin_url ?? "").trim();
  if (/^https?:\/\/\S+\.\S+/i.test(own)) return own;
  return asksLinkedinLink(label) ? LINKEDIN_NONE : null;
}
