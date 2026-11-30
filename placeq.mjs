/**
 * Two questions about place the record answers by arithmetic, and only
 * where it can (knowledge.mjs asks this before its other rules):
 *
 *  - "Do you (currently) reside / live within N miles of <this location /
 *    a town named>?": the miles between the person's own home on file
 *    (profile home_lat, home_lon) and the place, with a margin for reading
 *    towns as points: "Yes" well inside N, "No" well beyond it, otherwise
 *    the person's to say. Never a drive, a commute in minutes, a future
 *    ("will you", "able to") or a move.
 *  - "Are you willing to work at / commute to <this location / a town
 *    named>?": "Yes" only where that place lies inside the search area the
 *    person set (search_config radius_miles) from their own home; never
 *    "No", never a move, travel, a remote or hybrid arrangement, a number
 *    of days, a shift, or "any / other / different" locations.
 *
 * A place the posting names more than once is answered only where every
 * one of them gives the same answer. Pure; nothing printed or read.
 */
import { readLocation, townAt, milesBetween } from "./geo.mjs";
import { questionKey } from "./normalize.mjs";

const HERE = /^(?:this|the|our|this employer s|the employer s)(?: (?:job|work|position|role|store|office|branch|facility|site|hospital|clinic|center|centre|plant|warehouse|distribution center|worksite|work site|job site|posted|listed|assigned|primary|physical))* (?:locations?|location s|site|office|store|branch|facility|address|worksite|workplace)(?: (?:listed|posted|specified|stated|indicated|shown|named|above|below))?(?: (?:(?:of|for|in|on) (?:this|the) (?:job |position |role )?(?:posting|opening|job|position|role|description|advertisement|ad)|for which you are applying|you are applying (?:for|to)|you applied (?:for|to)|of this employer))?$|^(?:this|the) (?:job|position|role|posting|opening)(?: s)?(?: location)?$/;
const NOT_PLACE = /\b(relocat\w*|travel\w*|remote\w*|hybrid|any|other|another|multiple|different|various|all|several|shifts?|weekends?|nights?|evenings?|overtime|holidays?|days?|weeks?|hours?|per|if|when|required|necessary|needed|occasional\w*|rotat\w*|minutes?|drive|driving|commut\w* time|move|moving|future|later|eventually|interstate|abroad|international\w*)\b/;

/** The places a question's words name: the posting's own ("this location") or one town with its state; null where neither reads whole. */
function placesOf(target, posting) {
  const t = String(target ?? "").replace(/\s+(?:area|region|metro area|metropolitan area)$/, "").trim();
  if (!t || NOT_PLACE.test(t)) return null;
  if (HERE.test(t)) {
    if (!posting?.location) return null;
    const read = readLocation(posting.location, { title: posting.title ?? "", description: "" });
    if (read.mode === "remote" || !read.places.length || read.unread.length || read.states.length || read.abroad) return null;
    return read.places.map((p) => ({ lat: p.lat, lon: p.lon }));
  }
  // "princeton nj", "princeton new jersey", "our princeton nj office"
  const words = t.replace(/^(?:our|the|this employer s|this employer|the employer s)\s+/, "").replace(/\s+(?:office|location|store|branch|campus|facility|site|plant|warehouse|hospital|clinic)$/, "").split(" ");
  for (let s = 1; s <= 2 && s < words.length; s++) {
    const st = words.slice(words.length - s).join(" ");
    const town = words.slice(0, words.length - s).join(" ");
    if (town.split(" ").length > 3) continue;
    const p = townAt(town, st);
    if (p) return [{ lat: p.lat, lon: p.lon }];
  }
  return null;
}

const home = (p) => {
  const lat = Number(p?.home_lat);
  const lon = Number(p?.home_lon);
  return Number.isFinite(lat) && Number.isFinite(lon) && p?.home_lat !== null && p?.home_lon !== null && p?.home_lat !== "" && p?.home_lon !== "" && !(lat === 0 && lon === 0) ? { lat, lon } : null;
};

/** "Within N miles": the reading of a residence question, or null. */
export function residenceAsked(question) {
  const k = questionKey(question);
  const m = k.match(/^(?:do|are) you (?:currently |presently |now )?(?:reside|live|living|residing|located|based)(?: currently)? within (?:a |an )?(\d{1,3}) ?(?:miles?|mi)(?: radius)? (?:of|from) (.+)$/);
  if (!m) return null;
  return { miles: Number(m[1]), target: m[2] };
}

/** "Willing to work at / commute to <place>": the reading, or null. */
export function workPlaceAsked(question) {
  const k = questionKey(question);
  const m = k.match(/^(?:are you|would you be|will you be) (?:willing|able|comfortable|open)(?: and (?:able|willing))? to (?:work|report|commute)(?: (?:onsite|on site|in person|in office|in the office))? (?:at|in|to|from|out of) (.+)$/);
  if (!m) return null;
  return { target: m[1] };
}

/**
 * The record's answer to a place question: { answer, evidence, rule } or
 * null. `ctx`: { profile (home_lat, home_lon), posting (location, title),
 * search (radius_miles) }.
 */
export function placeAnswer(question, ctx = {}) {
  const me = home(ctx.profile);
  if (!me) return null;
  const r = residenceAsked(question);
  if (r) {
    if (!(r.miles >= 1 && r.miles <= 500)) return null;
    const places = placesOf(r.target, ctx.posting);
    if (!places) return null;
    const margin = Math.max(8, Math.round(r.miles * 0.2));
    const verdicts = new Set(places.map((p) => {
      const d = milesBetween(me.lat, me.lon, p.lat, p.lon);
      return d <= r.miles - margin ? "Yes" : d >= r.miles + margin ? "No" : null;
    }));
    if (verdicts.size !== 1 || verdicts.has(null)) return null;
    const v = [...verdicts][0];
    return { answer: v, evidence: [`the person's home on file and the place, ${v === "Yes" ? "well inside" : "well beyond"} ${r.miles} miles`], rule: "miles from the person's home on file to the place asked about" };
  }
  const w = workPlaceAsked(question);
  if (w) {
    const radius = Number(ctx.search?.radius_miles);
    if (!(radius > 0)) return null;
    const places = placesOf(w.target, ctx.posting);
    if (!places) return null;
    if (!places.every((p) => milesBetween(me.lat, me.lon, p.lat, p.lon) <= radius)) return null;
    return { answer: "Yes", evidence: [`the place is inside the person's own search area (${radius} miles from home)`], rule: "a place inside the search area the person set" };
  }
  return null;
}
