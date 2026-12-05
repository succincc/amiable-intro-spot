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
