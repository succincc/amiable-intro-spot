/**
 * A posting the form itself places abroad (owner, 6 Dec 2026: "I'm not applying to a job in like China"). A posting
 * saved as "Remote" or with no place can turn out, on its form, to ask "Do you require sponsorship to work in China?"
 * or "Do you have the right to work in the UK?": a member's Questions page had both, and Canada, Colombia and Costa
 * Rica. Where the posting's own place does not say the United States, such a question is not the member's to answer:
 * the posting is outside the United States and is set aside (apply.mjs OUTSIDE_US_REASON).
 *
 * Pure.
 */
import { OTHER_COUNTRY } from "./screening.mjs";
import { questionKey } from "./normalize.mjs";

const RIGHTS = /\b(authori[sz]\w*|eligib\w*|entitled|right to work|legally|lawfully|permit|sponsor\w*|visa|citizen\w*|reside|resident|located in|based in|work from)\b/;
const US_WORDS = /\b(united states|usa|u s a|u s|us|america)\b/;
const STATES = /\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/;
const STATE_NAMES = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia)\b/i;

/** Whether a posting's own place says the United States (a state, its name, or the country). */
export function placeSaysUS(location) {
  const raw = String(location ?? "");
  if (!raw.trim()) return false;
  if (OTHER_COUNTRY.test(questionKey(raw).replace(/\bnew mexico\b/g, "nm"))) return false;
  return STATES.test(raw) || STATE_NAMES.test(raw) || US_WORDS.test(questionKey(raw));
}

/** The items a stop note names (after "Stopped before clicking:" or "Stopped on:"), one by one. */
export function stoppedItems(note) {
  const m = String(note ?? "").match(/Stopped (?:before clicking|on):\s*([\s\S]*)$/);
  return m ? m[1].split(/;\s+/).map((x) => x.trim()).filter(Boolean) : [];
}

/** The other country a stop asks the member's right to work, live or be sponsored in, where the posting's place does not say the U.S.; else null. */
export function abroadAsked(note, location) {
  if (placeSaysUS(location)) return null;
  for (const item of stoppedItems(note)) {
    const k = questionKey(item);
    if (!RIGHTS.test(k) || US_WORDS.test(k)) continue;
    const m = k.match(OTHER_COUNTRY);
    if (m) return m[1];
  }
  return null;
}
