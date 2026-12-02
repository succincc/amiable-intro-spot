/**
 * plainrules.mjs: the plain readings the applier's older rules held alone
 * (Operation Renaissance, one engine; handover 9.3).
 *
 * Until 2 Dec 2026 apply.mjs answerQuestion carried these after the engine's
 * call, so the applier typed them on a live form while the Resolve All pass
 * (resolveall.mjs resolveQuestion) left the same question to the person: two
 * engines, one drifting from the other. They are here once, called by
 * resolveQuestion, so the pass and the applier read them the same way:
 *
 *   citizenship   "Are you a U.S. citizen?" from the citizenship the person confirmed, a yes or a no; with "or a
 *                 permanent resident / national" a Yes only for a citizen (a non-citizen may be either: theirs)
 *   referral      nobody referred an application this system found by search: "No"; the name box that goes with
 *                 it "N/A" (never where it also asks of a relative: that is the person's)
 *   marketing     newsletters, a talent community, promotional messages: "No" (owner rule 7: never)
 *   commute       the search only offers postings inside the radius the person set: "Yes"
 *   on site       the same, for working at the posting's own place; a schedule (days a week, hybrid) is theirs
 *   citizenship, other shapes   a list of countries with "None of the above", another citizenship, the country of
 *                 citizenship: from the confirmed citizenship (fromprofile.mjs)
 *   lives in      the state on the profile against the form's own list of states, or the United States (livesin.mjs)
 *
 * Never a legally significant matter by a default: every rule but citizenship
 * stands behind legalguard.mjs fallbackMay, and citizenship speaks only from
 * the person's own confirmed fact, about the United States. { answer, why,
 * source } or null. Pure.
 */
import { questionKey } from "./normalize.mjs";
import { aboutUS, isCompound } from "./screening.mjs";
import { fallbackMay } from "./legalguard.mjs";
import { fromProfile } from "./fromprofile.mjs";
import { livesInListedState } from "./livesin.mjs";

const US_CITIZEN = /\b(u\.?s\.?a?\.?|united states)\s+citizen\b|\bcitizen of the (u\.?s\.?a?\.?|united states)\b/i;
const OR_OTHER_STATUS = /\b(or|and)\b[^?]*\b(permanent resident|national|green card|lawful|asylee|refugee|resident alien|protected individual)\b/i;
const REFERRED = /\b(were|was|are|have) you (been )?referred\b|referred by (a|an) (current|existing)|encouraged? or refer(red)? you|refer(red)? you to apply/i;
const REFERRER_NAME = /^\s*if (applicable|any|so|yes)\b[^.?]{0,90}\bname of the (person|employee|individual|team member)\b/i;
const MARKETING = /\b(additional emails?|marketing communications?|newsletters?|talent (community|network)|promotional)\b/i;
// asr/rec (production wording, 5 postings): "if there is a specific location, are you willing to work in that location": the posting's own place.
const ON_SITE = /\b(on-?site|in the office|work from the office)\b|\bwilling to work (?:in|at|from|out of) (?:that|this|the (?:posted|listed|specified|job(?:'s|’s)?|position(?:'s|’s)?)) (?:specific |work )?(?:location|office|site)\b/i;
const SCHEDULE = /\b(five days a week|5 days a week|hybrid schedule|days per week|days a week)\b/i;
/** A line of a letter or a notice read as a label ("Thanks for joining our talent community!"): never a question put to the person. */
const LETTER = /^(thanks|thank you|your |you |we |hi |hello|dear |sorry|congratulations|unfortunately|note |filled |it has |stopped )/;
const asked = (k) => !LETTER.test(k) && k.split(" ").length <= 30;

export function plainAnswer(question, p = {}, company = "") {
  const q = String(question ?? "").trim();
  if (!q || q.length > 260) return null;
  const k = questionKey(q, company);
  // Several conditions in one are weighed one at a time by the engine's compound step, never settled by one of them.
  if (isCompound(q) || /\b(clearance|convicted|felony|sponsor\w*|authori[sz]ed to work)\b/.test(k)) return null;
  if (p?.citizenship && US_CITIZEN.test(q) && asked(k) && !/\b(not|other than|dual|another|which|what|list|explain|if (not|no))\b/.test(k)) {
    if (!aboutUS(q, p)) return null;
    const us = /^united states/i.test(String(p.citizenship).trim());
    if (!us && OR_OTHER_STATUS.test(q)) return null;
    return { source: "verified", answer: us ? "Yes" : "No", why: "the person's own citizenship on file, asked of the United States" };
  }
  // asr/rec: the last of the applier's own readings (apply.mjs answerQuestion called fromprofile.mjs and its own
  // livesInListedState after the engine until 3 Dec 2026). Citizenship in the other shapes it is asked in, from the
  // person's own confirmed citizenship only: a list of countries with "None of the above", another citizenship, the
  // country of citizenship. (The profile's links are a field's value: fieldanswer.mjs and the applier's fieldValue.)
  if (p?.citizenship && /\bcitizen/i.test(q) && asked(k)) {
    const c = fromProfile(q, p);
    if (c) return { source: "verified", answer: c, why: "the person's own citizenship on file" };
  }
  if (!fallbackMay(q, company)) return null;
  // Where the person lives against the form's own list of states, or the United States (livesin.mjs): the state on the profile.
  {
    const lives = asked(k) ? livesInListedState(q, p) : null;
    if (lives) return { source: "verified", answer: lives, why: "the state on the person's own profile, against the places the question lists" };
  }
  if (REFERRER_NAME.test(q) && !/\b(relative|related|family|household)\b/i.test(q)) return { source: "derived", answer: "N/A", why: "nobody referred an application found by search: the name that goes with it" };
  if (REFERRED.test(q) && asked(k) && !/\b(relative|related|family|household|who|whom|name)\b/i.test(q)) return { source: "derived", answer: "No", why: "nobody referred an application found by search" };
  if (MARKETING.test(q) && asked(k) && !/\b(application|apply|privacy|terms)\b/i.test(q)) return { source: "derived", answer: "No", why: "marketing, a newsletter or a talent community: never (owner rule 7)" };
  if (/\b(commute|commuting)\b/i.test(q) && asked(k) && !/\b(how (far|long|many)|miles|minutes|hours|distance|describe|explain|relocat\w*)\b/i.test(q)) return { source: "derived", answer: "Yes", why: "the search only offers postings inside the radius the person set" };
  if (ON_SITE.test(q) && asked(k) && !SCHEDULE.test(q) && !/\b(how many|interview|describe|explain|relocat\w*|travel)\b/i.test(q)) return { source: "derived", answer: "Yes", why: "working at the posting's own place, inside the radius the person set" };
  return null;
}
