// The questions whose answer has one home: the profile.
import { aboutUS, isCompound } from "./screening.mjs";
import { linkedinOrNone } from "./linkedinlink.mjs";

/**
 * What the profile itself says to a question, however the form words it: the
 * owner's links, and their citizenship in each of the shapes it is asked in.
 * These are facts with one home, so where the profile changes the saved
 * answer changes with it. Null where the profile does not settle it.
 */
export function fromProfile(q, p) {
  const l = String(q ?? "").toLowerCase();
  // Two questions in one is never answered from one fact (screening.mjs).
  if (isCompound(q)) return null;
  const link = (v) => (/^https?:\/\/\S+\.\S+/i.test(String(v ?? "").trim()) ? String(v).trim() : null);
  // The owner's rule (5 Dec 2026): "N/A" where the member has no LinkedIn link on file (linkedinlink.mjs).
  if (/linked ?in/.test(l) && !/hear about|source|how did you/.test(l)) return link(p.linkedin_url) ?? linkedinOrNone(p, q);
  if (/git ?hub/.test(l)) return link(p.github_url);
  if (/\b(portfolio|personal (web)?site|personal url|your website|website url)\b/.test(l)) return link(p.portfolio_url);
  const c = String(p.citizenship ?? "").trim();
  if (c && /\bcitizen/.test(l)) {
    const onlyUS = /^united states only$/i.test(c);
    const us = /^united states/i.test(c);
    // A list of other countries, with "None of the above" at its end.
    if (/which, if any|any of the following|all that apply|any of these/.test(l)) return onlyUS ? "None of the above" : null;
    // "...of the United States or Canada?" names a country the record says
    // nothing about: the person's to answer.
    if (/\b(u\.?s\.?a?\.?|united states|american)\s+citizen|citizen of the (u\.?s\.?a?\.?|united states)/.test(l)) return aboutUS(q, p) ? (us ? "Yes" : "No") : null;
    if (/(dual|multiple|more than one|another|other|second)\b[^?]{0,30}citizen/.test(l)) return onlyUS ? "No" : /and another/i.test(c) ? "Yes" : null;
    if (/(country|countries|nation) of citizenship|citizenship (country|status)|what is your citizenship|^citizenship\b|citizen of (which|what) country/.test(l)) return us ? "United States" : null;
  }
  return null;
}
