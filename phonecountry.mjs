/**
 * phonecountry.mjs: the country list of a phone group is asked for a country, never for the number (Assurance).
 *
 * Production round 46983934974 (2 Dec, both Greenhouse lanes): on 20 of 20 forms reached, the required list read
 * "country country country phone" was answered with the phone NUMBER ("wanted a 10-letter answer -> empty; none of
 * its lines is the answer on file") and every posting stopped on it: 90 parked postings carry that stop (answers
 * audit 46976333790). The live form draws the country list and the number in one group whose legend is "Phone";
 * the label reader appends a group's legend where no part of the label has two words, so the list read as a phone
 * field and the general "phone" rule answered it. The fixtures had no legend and passed.
 *
 * Here: a label that names a country and then only the group it stands in ("phone") is the phone's country. Pure.
 */

const norm = (label) => String(label ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Whether a label is a phone group's country list: every word is "country" (the label, its id, its name), then the
 * group's own word or words (phone, phone number, mobile, telephone) and nothing else. "Country code", "phone
 * country code" and the like are the dial-code rule's own; a question in words is never this.
 */
export function phoneCountryAsked(label) {
  const w = norm(label).split(" ").filter(Boolean);
  if (w.length < 2 || w[0] !== "country") return false;
  let i = 0;
  while (i < w.length && w[i] === "country") i++;
  const rest = w.slice(i);
  if (!rest.length || rest.length > 3) return false;
  return rest.every((x) => /^(phone|number|mobile|telephone|tel)$/.test(x)) && rest.some((x) => /^(phone|mobile|telephone|tel)$/.test(x));
}

/**
 * The country for that list, from the record alone: the profile's country, written as these lists write it
 * ("US", "USA", "United States of America" are "United States": the line reads "United States +1"), or null where
 * the record holds none (the list is then left for the person: a number's shape is not the person's country).
 */
export function phoneCountryAnswer(profile) {
  const c = String(profile?.country ?? "").trim();
  if (!c) return null;
  if (/^(u\.?\s?s\.?(\s?a\.?)?|united states( of america)?|america)$/i.test(c)) return "United States";
  if (/^(u\.?\s?k\.?|great britain|britain)$/i.test(c)) return "United Kingdom";
  return c;
}
