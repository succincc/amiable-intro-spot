// consentall.mjs: "Consent to all options on my behalf" (owner, 5 Dec 2026). One choice the member makes in
// onboarding (the review step, beside the authorization to apply) or in Settings, kept as their dated standing
// answer `consent_all`. With it, ApplyNow gives every consent an application asks for: to apply, to be contacted
// (calls, texts, email), to the use of their data (processing, sharing with the employer's partners, keeping it for
// other roles), to background checks and drug tests, to AI screening and interview recording, and to agreements an
// employer requires to apply (arbitration, a non-compete, an electronic signature).
//
// Never, whatever is chosen: anything that costs the member money or asks for bank, card or payment details;
// marketing (newsletters, promotions, talent communities, job alerts), which is not a consent to anything about the
// application and would fill the inbox ApplyNow reads for the employer's answer; and a legally significant fact (a conviction, work authorization), which is a fact, not a consent. A member's own No
// to one consent (a standing answer of theirs) still wins over the general Yes. Mirrored in src/lib/standing.ts.
// Pure.

export const CONSENT_ALL = "consent_all";

/** Whether the member gave consent to all (their dated Yes). */
export function consentAllOn(profile = {}) {
  const e = profile?.standing_answers?.[CONSENT_ALL];
  const v = String((e && typeof e === "object" ? e.value : e) ?? "").trim().toLowerCase();
  const at = e && typeof e === "object" ? Date.parse(String(e.at ?? "")) : NaN;
  return v === "yes" && Number.isFinite(at);
}

/**
 * "Complete assessments for me" (owner, 5 Dec 2026: "on by default, but part of the consent screen"): ON unless the
 * member turned it off (their dated standing answer assess_auto "No", or the older switch assess_delegate false).
 * What it covers is assessexec.mjs's: questionnaires, written exercises, work samples, and personality questionnaires
 * from the member's own work style, unless the employer forbids AI or anyone else; never a test of the person.
 */
export const ASSESS_AUTO = "assess_auto";
export function assessAutoOn(profile = {}) {
  if (profile?.assess_delegate === false) return false;
  const e = profile?.standing_answers?.[ASSESS_AUTO];
  const v = String((e && typeof e === "object" ? e.value : e) ?? "").trim().toLowerCase();
  return v !== "no";
}

/** What consent to all never covers: money, and payment or bank details. */
export const MONEY = /\b(pay(ing|ment)?s? (a |an |the )?(fee|deposit|charge)|fees?|deposit|bank( account)?|banking|routing number|credit card|debit card|card number|payment (details|information|method)|wire|purchase|subscription|charge (my|your))\b/i;

/** Marketing: not a consent about the application (texts or calls about it are, and are covered). */
export const PROMO = /\b(marketing|newsletters?|promotion(al|s)?|special offers?|offers and|deals|talent (community|network|pool)|job alerts?|mailing list|subscribe|subscription)\b/i;

/** Whether consent to all covers a consent with these words: anything but money and marketing. */
export function coveredByConsentAll(profile = {}, words = "") {
  const w = String(words ?? "");
  return consentAllOn(profile) && !MONEY.test(w) && !PROMO.test(w);
}
