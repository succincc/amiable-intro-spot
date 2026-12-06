// Postings marked "the same again after a retry: not retried again" whose
// stop a later change was made for, each offered once more.
//
// A posting that stops twice the same way is not offered again
// (apply.mjs, sameStopAgain), so a portal is not visited round after round
// for nothing. The cost: a stop fixed after its posting was marked never
// reaches that posting. The rounds of 28 Nov marked, among others, the six
// SuccessFactors registrations the password rule was later fixed for, the
// Oracle postings whose APPLY NOW was later pressed, the board pages whose
// Apply link was later followed, and five Workday postings that had met only
// Workday's maintenance page.
//
// Each entry is one fix: the stop it answers (the note's own words, and the
// portal where that is part of it) and when it was made. A marked posting
// whose last word is older than the fix is offered once; offered and
// stopping the same way again, it is marked again after the fix and never
// matches that entry again. One retry per posting per fix, never a loop.
//
// Each offer is written on the posting itself where the database has the
// place for it (jobs.reoffered_for and reoffered_at, migration
// 20261129130000): which fix it was offered for, and when. A posting is
// never offered twice for one fix, whatever its dates say, and what became
// of each offer can be counted afterwards (recovered.mjs) — attempted,
// pressed, sent, confirmed by the employer, or stopped again and how.
//
// Pure, so it has its own checks (unit.mjs).
import { mayOfferAgain, sentPerhaps } from "./submitgate.mjs";

export const MARK = "the same again after a retry";

/** The stops a parked posting may be offered again from, after a change (apply.mjs requeueStaleParked). */
export const RETRYABLE_PARKED = ["incomplete", "error", "no_form", "login"];

/** When the Breakthrough release (Pinpoint lists, Paylocity how-heard) reached main: ee6bd4f. */
const BREAKTHROUGH = "2026-12-01T22:11:38Z";
/** When the closure release (read-back, empty screen, sign-in limit, legal guard) reached main: d7adbe9. */
const CLOSURE = "2026-12-02T02:24:14Z";
/** The end of Operation Renaissance (22:05 UTC, 2 Dec): its own fixes reach main at or after this. */
const RENAISSANCE = "2026-12-02T22:05:00Z";

/**
 * Operation Assurance's fixes reach main some hours into 3 Dec; the hour is not known when this is written. Set
 * late on purpose: a posting parked by the OLD code any time before the merge is still offered, and one parked by
 * the new code before this hour is offered once more at most (`reoffered_for` keeps each to once).
 */
const ASSURANCE = "2026-12-03T12:00:00Z";

/** How many parked postings one round puts back after a change to the applying code (apply.mjs requeueStaleParked). */
export const STALE_A_ROUND = 200;
/**
 * The stops retried after a change, in the two shares a round reads them: [this program's own (error, no form, a
 * sign-in), a question nothing on file answers]. The first is read first and whole; the second takes what is left. Pure.
 */
export function staleShares(reasons = RETRYABLE_PARKED) {
  return [reasons.filter((r) => r !== "incomplete"), reasons.filter((r) => r === "incomplete")];
}

export const REFIXED = [
  {
    key: "sf-registration",
    why: "SuccessFactors registration made within the portal's own password rules, its profile visibility chosen privately (selftest: successfactors)",
    note: /the SuccessFactors registration form did not go through/,
    ats: /^successfactors$/i,
    at: "2026-11-29T02:12:05Z",
  },
  {
    key: "sf-walled",
    why: "the same SuccessFactors portals, where the first registration's refusal had stopped the rest of a run",
    note: /this portal's sign-in already refused an earlier job in this run/,
    ats: /^successfactors$/i,
    at: "2026-11-29T02:12:05Z",
  },
  {
    key: "oracle-apply-now",
    why: "Oracle: a posting's own page taken for the form is entered by its APPLY NOW (selftest: oracle)",
    note: /^No submit button found after filling \d+ fields\./,
    ats: /^oracle$/i,
    at: "2026-11-29T02:02:33Z",
  },
  {
    key: "oracle-email-first",
    why: "Oracle: an email-first step that does not move after Next is said as what it is",
    note: /^The page has a form with only 0 fillable field/,
    ats: /^oracle$/i,
    at: "2026-11-29T02:02:33Z",
  },
  {
    key: "board-apply-link",
    why: "a job board's own Apply link that hands on to the employer's site is followed there (selftest: board page)",
    note: /^No submit button found after filling \d+ fields\./,
    ats: /^(none|)$/i,
    at: "2026-11-29T01:50:31Z",
  },
  {
    key: "security-questions",
    why: "an account form that asks for security questions is set out for the person's answers (selftest: security questions)",
    note: /^Could not get past the sign-in wall: no Create Account button on the page/,
    ats: /./,
    at: "2026-11-29T07:00:00Z",
  },
  {
    key: "workday-maintenance",
    why: "a portal's own maintenance page is put back for a later run, not filed as a page with no form (selftest: portal down)",
    note: /^Never reached an application form/,
    ats: /^workday$/i,
    at: "2026-11-29T07:00:00Z",
  },
  {
    key: "board-signup-wall",
    why: "an Apply that opens a job board's sign-up page is handed to the person as that board's wall, nothing typed into it (selftest: own site sign-up)",
    note: /^No submit button found after filling \d+ fields\. The page offered: (?=[^;]*\bPost a job\b)(?=[^;]*\bLog in\b)[^;]*; [1-4] box\(es\)\./,
    ats: /^(none|)$/i,
    at: "2026-11-30T14:00:00Z",
  },
  {
    key: "workday-account-step",
    why: "Workday's Create Account/Sign In step drawn as a chooser (its boxes behind Sign in with email, a language picker its one control) is taken as the wall it is (selftest: workday sign-in step)",
    note: /^No submit button found after filling 0 fields\./,
    ats: /^workday$/i,
    at: "2026-11-30T19:40:17Z",
  },
  {
    // Owner, 5 Dec 2026 (a major bug: Tim's J&J Workday stop at its sign-in page): account creation was off for every
    // member who never opened Settings, the column's default. It is on now unless the member turned it off
    // (standing.mjs accountsOn); the postings parked under the old default's words are offered once more. Parked by the
    // new code, a stop says "Account creation is turned off in your Settings", which this never matches.
    key: "accounts-default-on",
    why: "a portal that asks for an account first is registered for every member unless they turned it off in Settings (standing.mjs accountsOn; selftest: workday sign-in step)",
    note: /Turn on account creation in Settings/,
    ats: /.*/,
    at: "2026-12-05T06:00:00Z",
  },
  {
    key: "walled-not-tried",
    why: "a posting never tried because its portal refused an earlier posting's sign-in that run is no longer filed as its own repeat stop, and its attempt is given back (signinrest.mjs notTriedHere)",
    note: /this portal's sign-in already refused an earlier job in this run/,
    ats: /./,
    at: "2026-12-01T08:00:00Z",
  },
  // Renaissance (2 Dec): the fixes of the Breakthrough and closure releases, which shipped with no entry
  // (pre-flight P1-A). Note shapes are the holds report's (audit 46776117059; cl-rel.md). Each is offered
  // once; a posting whose Submit was or may have been pressed is never offered (markedOfferable).
  {
    key: "pinpoint-pick-lists",
    why: "Pinpoint's pick-one boxes drawn over hidden lists, their lines carrying no roles, are opened and read (selftest: pinpoint)",
    note: /offered no options/i,
    ats: /^pinpoint$/i,
    at: BREAKTHROUGH,
  },
  {
    key: "paylocity-how-heard",
    why: "Paylocity's how-did-you-hear box, named only by its machine name, is answered from where the posting was found (selftest: paylocity how heard)",
    note: /Please select an option|how did you hear|howDidYouHearAboutUs/i,
    ats: /^paylocity$/i,
    at: BREAKTHROUGH,
  },
  {
    key: "icims-frame-detached",
    why: "iCIMS: a frame loaded again before a press is put back once, not filed as this program's defect (framegone.mjs)",
    note: /Frame was detached|frame got detached/i,
    ats: /^icims$/i,
    at: CLOSURE,
  },
  {
    key: "workday-empty-screen",
    why: "a portal's application step drawn with nothing on it is given its time and one reload, and said as an empty screen if it stays so (blankscreen.mjs; selftest: workday late)",
    note: /^No submit button found after filling \d+ fields\. The page offered: no buttons; \d+ box\(es\)\./,
    ats: /^(workday|eightfold)$/i,
    at: CLOSURE,
  },
  {
    key: "workday-bare-step",
    why: "Workday's Create Account/Sign In step drawn without its account widget gets the same wait and reload before it is called a page with no form (blankscreen.mjs)",
    note: /^Never reached an application form/,
    ats: /^workday$/i,
    at: CLOSURE,
  },
  {
    key: "signin-time-limit",
    why: "a Workday sign-in that never answers ends at its own limit and is said as a sign-in, not as a form given up on after the whole budget (phasecap.mjs)",
    note: /^Gave up after \d+ ?s\b/,
    ats: /^workday$/i,
    at: CLOSURE,
  },
  {
    key: "greenhouse-phone-country",
    why: "Greenhouse's phone country, a react-select under the select prefix (select__single-value), is read as chosen; the number redrawn empty is typed again on read-back (selftest: readback)",
    note: /\bcountry country country\b/i,
    ats: /^greenhouse$/i,
    at: CLOSURE,
  },
  {
    key: "readback-required",
    why: "a form is read back before the press: a required field left empty stops it there and is named for the person, never pressed and refused by the employer (formverify.mjs; selftest: readback)",
    note: /\bRequired field\b|^\(\d+ out of \d+ issues\)|^Please enter all required fields/,
    ats: /./,
    at: CLOSURE,
  },
  // Renaissance, agent EXE (this operation's own fixes; dated at the operation's end: a posting marked by the older
  // code before these reach main is offered once, and jobs.reoffered_for keeps it to once).
  {
    key: "workday-header-only",
    why: "a portal step that drew only its own header (a language picker, Settings, the account's button) and no application step is given its time and one reload like an empty screen, and said as that if it stays so (blankscreen.mjs isChromeOnly; selftest: workday late)",
    note: /^No submit button found after filling 0 fields\. The page offered: (?=[^;]*\bSettings\b)[^;]*; 0 box\(es\)\./,
    ats: /^workday$/i,
    at: RENAISSANCE,
  },
  {
    // Round 46983934974 (2 Dec, 22:20 UTC): 5 Workday postings filed with the first note, 1 with the second and the
    // posting's own Apply still on the page. The second note is every "no form" stop's, so it is offered on Workday
    // only, once (reoffered_for), where the page it names is the posting itself.
    key: "workday-blank-door",
    why: "a posting's own page drawn with nothing on it when its way in was looked for (no banner answered, Apply never pressed; the later reload drew the posting, a cookie banner over its Apply) is given its time and one reload at the door, so the banner, Apply and the sign-in follow in order (blankscreen.mjs giveDoorTime; selftest: workday door)",
    note: /^No submit button found after filling 0 fields\. The page offered: (?=[^;]*\bAccept Cookies\b)[^;]*; 0 box\(es\)\.|^Never reached an application form\b/,
    ats: /^workday$/i,
    at: ASSURANCE,
  },
  {
    // Round 46983934974, both Greenhouse lanes: the list required and empty on 20 of 20 forms reached, after the two
    // earlier fixes for it (greenhouse-phone-country, profile-field-controls) had each offered their postings once.
    key: "greenhouse-phone-legend",
    why: "Greenhouse's phone country as the live form draws it (the group a fieldset under the legend Phone, so the list read \"country country country phone\" and was answered with the phone number; its lines without roles; a required stand-in box of its own named as a second item \"phone\") is asked for the country on record, chosen, re-chosen on read-back from its drawn lines, and counted once (phonecountry.mjs, drawnpick.mjs listStandIn, formverify.mjs; selftest: readback)",
    note: /\bcountry country country phone\b/i,
    ats: /^greenhouse$/i,
    at: ASSURANCE,
  },
  {
    // asr/exe (formrecover.mjs): a screen refused, or a box the form marks refused, over the format of a value on file
    // whose error shows the shape it wants (a phone "as (555) 555-5555", a ZIP+4, a date "MM/DD/YYYY"). Before: set out
    // for the person, who had nothing to answer (selftest "form recovery": 2 of 3 failed with these notes).
    key: "format-refusal",
    why: "a value refused for its format where the form's own error shows the shape it wants (a phone, a ZIP code, a date) is typed again in that shape, the same digits, and the screen pressed again once, or the form read back again before Submit; never a final Submit pressed twice (formrecover.mjs; selftest: form recovery)",
    note: /(?:refused to move past this screen over|the form refuses what it holds)[^\n]{0,300}?(?:\(\d{3}\) ?\d{3}-\d{4}|\b\d{3}[-.]\d{3}[-.]\d{4}\b|\b[x#]{3}[-.][x#]{3}[-.][x#]{4}\b|\b\d{5}-\d{4}\b|\bmm\/dd\/yyyy\b|\byyyy-mm-dd\b)/i,
    ats: /./,
    at: ASSURANCE,
  },
  {
    key: "profile-field-controls",
    why: "a profile field the record holds, left empty: a state, a country or a degree drawn as a list, a school that is no university or college, and an education block's date boxes answered from the education on the resume, never a job's (edublock.mjs; selftest: profile controls, realistic form)",
    // An item that is a field's own name (no question mark in it): "select input-7 state", "degree", "end date month ...".
    note: /Stopped before clicking: (?:[^\n]*; )?(?:please select |select )?(?:[\w-]+ )?(?:state|province|country|degree|school(?: or university| name)?|(?:end|start)[- ]date[- ]?(?:month|year)|first name|middle name)\b[^;?\n]{0,60}(?:;|$| \[)/i,
    ats: /./,
    at: RENAISSANCE,
  },
  {
    // A beta tester's rounds of 5 Dec 2026 (evening): prior-employment questions the owner's rule answers No, in
    // wordings it did not read (the asking sentence followed by "Current Employees: Please apply via ...", "in any
    // capacity at", "any other <employer> company", "or companies it has acquired (e.g. ...)"), and "did any of our
    // employees tell you about / refer you", set out for the member; the application waited.
    key: "owner-rule-wordings",
    why: "earlier employment at an employer the résumé does not name, asked in the sentence that asks, \"in any capacity\", \"any other <employer> company\" or with acquired companies named, and a referral by someone at the employer, answered No by the owner's rule (ownerrules.mjs; unit: a beta tester's wordings)",
    note: /Stopped before clicking:[^\n]{0,400}?\b(?:previously (?:been )?(?:employed|worked)|current or previous employee|currently or have you (?:ever|previously) (?:been|worked)|ever been employed|worked in any capacity|any other [^;?\n]{1,40} company|employees? (?:tell|told|refer)|were you referred)\b/i,
    ats: /./,
    at: "2026-12-05T23:30:00Z",
  },
  {
    // The same evening, the owner's rule: a required LinkedIn box with no link on file answered "N/A" (about 90 forms
    // in one round stopped on it).
    key: "linkedin-na",
    why: "a box asking for the member's LinkedIn link answered \"N/A\" where they have none on file, the owner's rule of 5 Dec 2026 (linkedinlink.mjs; unit: linkedin)",
    note: /Stopped before clicking:[^\n]{0,400}?\blinked ?in\b/i,
    ats: /./,
    at: "2026-12-05T23:30:00Z",
  },
  {
    // A beta tester's inbox (6 Dec 2026): Oracle's "Confirm your identity" code typed into the first of six one-digit
    // boxes, and two workers' codes taken for each other; both fixed (apply.mjs typeCode, one Oracle first step at a
    // time for the mailbox, gmail.server.ts employerNames).
    key: "oracle-emailed-code",
    why: "Oracle's emailed code typed one character a box, one first step at a time for the mailbox, and read by the employer's own name (unit: emailed code)",
    note: /^Oracle emailed a verification code and it could not be read from the inbox\.|Oracle asked for a code/i,
    ats: /^oracle$/i,
    at: "2026-12-06T01:30:00Z",
  },
  {
    // The owner's second LinkedIn rule (6 Dec 2026): a box that will not take "N/A" (a web-address box, or a form that
    // refused it) takes https://linkedin.com; the next round's dozen stops on such boxes are offered once more.
    key: "linkedin-link-fallback",
    why: "a LinkedIn box that will not take \"N/A\" given https://linkedin.com, the owner's rule of 6 Dec 2026 (linkedinlink.mjs; unit: linkedin fallback)",
    note: /Stopped before clicking:[^\n]{0,400}?\blinked ?in\b/i,
    ats: /./,
    at: "2026-12-06T01:00:00Z",
  },
  {
    // The beta testers' 23:01 round of 5 Dec 2026: sponsorship asked "do you require, or at any time in the future will
    // you require" (read as two questions), the essential functions with no accommodation words, relatives where the
    // member had said "unsure", "Mobile" offered as "Personal Cell Phone", a held dialling code whose pill could not be
    // read ("not valid for this region").
    key: "evening-round-stops",
    why: "now-or-later sponsorship in one breath, the essential functions asked plainly, relatives beside an \"unsure\", a cell phone's kind and the dialling code (unit: 23:01 round)",
    note: /\b(?:at any time in the future will you require|essential functions of the (?:position|job|role)|relatives? who works? for|immediate family members?|phone device type|not valid for this region|field location is required|invalid date|current location ✱ location location-input|federal laws require that employers hire)/i,
    ats: /./,
    at: "2026-12-06T00:30:00Z",
  },
  {
    // The beta testers' 01:59 round of 6 Dec 2026: Workday's "What is your desired start date in your new role?" in
    // three spinbuttons (its filler read one block where it meant every block, and never ran), "Have you ever worked
    // for …?" whose group sits in a wrapper of another name, and "If yes, what are some locations of interest?" given
    // a paragraph of motivation.
    key: "workday-question-stops",
    why: "Workday's start date in spinbuttons, the worked-here group named only on its buttons, and locations of interest from the record (selftest: desired start date in three spinbuttons)",
    note: /\b(?:desired start date|have you ever worked for|previously worked for [^;]{0,80}affiliated|locations of interest)\b/i,
    ats: /^workday$/i,
    at: "2026-12-06T03:30:00Z",
  },
  {
    // The owner's rules of 6 Dec 2026 (ownerrules.mjs 6-10, pay.mjs): a beta tester's Questions page held 921 questions
    // on 608 applications, most "literally on the résumé" or "not on the résumé, so No": experience, clearance, a
    // government official, "the United States or Canada", prior employment by a list of names, salary, where to work,
    // "Why <employer>?".
    key: "owner-rules-six-dec",
    why: "not on the résumé is No, a clearance none held, a government official No, the U.S. answers \"or Canada\", prior employment by a list, salary the posting's middle, cities from the record, why-us written (unit: owner's rules of 6 Dec 2026)",
    note: /\b(?:years of (?:\w+ ){0,6}experience|do you have (?:\w+ ){0,6}experience|security clearance|government (?:employee|official)|united states or canada|directly employed with|provide services to|salary range|salary (?:are|would) you|cities are you available|locations of interest|why [a-z0-9&.' -]{2,40}\?)/i,
    ats: /./,
    at: "2026-12-06T04:30:00Z",
  },
  {
    // 6 Dec 2026, the 02:37 round: one member's Workday forms refused "The number is not valid for this region" 48
    // times while the box held their own ten digits, left as they were. Refused so, the number is typed again key by
    // key, once a posting; the held number's shape is logged in words.
    key: "phone-region-retype",
    why: "a Workday phone refused as not valid for this region typed again key by key (unit: phone region)",
    note: /not valid for this region/i,
    ats: /^workday$/i,
    at: "2026-12-06T05:00:00Z",
  },
  {
    // 6 Dec 2026, the 02:37 round: Workday's education entry refused "From" and "To (Actual or Expected)" on ten
    // forms; the years now come from the résumé's dated school (educationYears).
    key: "workday-education-years",
    why: "Workday's education From and To years from the résumé's school (unit: education years)",
    note: /To \(Actual or Expected\)|datesectionyear-input/i,
    ats: /^workday$/i,
    at: "2026-12-06T05:15:00Z",
  },
  {
    // 6 Dec 2026, the 03:13 round: every SuccessFactors application at two employers stopped on "(intermediate value)
    // is not iterable": the Terms of Use Accept search looped over a single-element lookup as if it were a list.
    key: "sf-accept-list",
    why: "SuccessFactors' Terms of Use Accept search walks every button (unit: single-element lookup)",
    note: /is not iterable/i,
    ats: /^successfactors$/i,
    at: "2026-12-06T05:30:00Z",
  },
  {
    // 6 Dec 2026, the 03:13 round: Oracle's email step refused Next with "You need to agree to the terms and
    // conditions." after the notice was accepted: its input is hidden under a drawn box and the label's middle is
    // the terms link. The box is ticked each way until it reads ticked (selftest: oracle).
    key: "oracle-terms-tick",
    why: "Oracle's email-step terms box ticked through its drawn box, the label's edge or the input's own click (selftest: oracle)",
    note: /need to agree to the terms|notice box not ticked/i,
    ats: /^oracle$/i,
    at: "2026-12-06T05:30:00Z",
  },
  {
    // 6 Dec 2026, the 03:13 and 03:35 rounds (five postings): Oracle's email step did not move after Next, an invisible
    // check's answer field on the page and nothing shown. Next is pressed once more after the check has had time to
    // answer (the owner's rule for invisible checks; nothing ticked or solved) (selftest: oracle).
    key: "oracle-invisible-next",
    why: "Oracle's email step pressed once more after an invisible check has had time to answer (selftest: oracle)",
    note: /showed no human check \(an invisible/i,
    ats: /^oracle$/i,
    at: "2026-12-06T05:45:00Z",
  },
];

/**
 * Stops filed as a human check nobody saw — an invisible check's answer
 * field on the page and the step refused, its cause not shown (review.mjs:
 * "unproven") — where a later fix was for a cause of this program's that
 * looks the same. Human checks are never retried as such (RETRYABLE_PARKED),
 * so these are offered once each, by their own words, never one whose
 * Submit was or may have been pressed (none of them reached a Submit).
 */
export const UNPROVEN = [
  {
    // The owner's rule (6 Dec 2026): a form whose check shows nothing is pressed; only a shown challenge is handed
    // over. The postings handed to the member at Submit over an invisible check alone (47 Ashby in one round) are
    // offered once more, to be pressed.
    key: "invisible-check-press",
    why: "a form whose human check shows nothing is pressed, the owner's rule of 6 Dec 2026; a challenge shown after the press is still handed over (empwall.mjs atSubmit)",
    note: /^(?:Ashby|BambooHR|JazzHR): handed to you at Submit\. This employer's own form carries a human check that decides when Submit is pressed/,
    ats: /^(?:ashby|bamboohr|jazzhr)$/i,
    at: "2026-12-06T02:00:00Z",
  },
  {
    key: "icims-door",
    why: "iCIMS: its email step's Next is no longer pressed with the email box empty before its own door fills it and accepts its notice (selftest: icims)",
    // Both wordings the door has used: production's six iCIMS stops carry
    // the older one ("…ran its own human check on the visit and did not let
    // the email through."; verify 46423677814 attempts, and the 16:00 round
    // of 30 Nov offered the eleven Eightfold ones and none of these).
    note: /^The portal's first step ran its own (?:invisible human check \(|human check on the visit and did not let the email through\.)/,
    ats: /^icims$/i,
    at: "2026-11-30T14:00:00Z",
  },
  {
    key: "door-email-step",
    why: "Eightfold portals met by the same email-first door (icimsDoor, its older words): the door now watches ten seconds after Next, so a challenge drawn late is seen and said, not guessed (selftest: icims)",
    note: /^The portal's first step ran its own human check on the visit and did not let the email through\./,
    ats: /^eightfold$/i,
    at: "2026-11-30T14:00:00Z",
  },
];

/** The fix an unproven human-check stop is to be offered once more for, or null. */
export function unprovenOffer(row, fixes = UNPROVEN) {
  if (!row || row.status !== "needs_help" || row.help_reason !== "captcha") return null;
  if (row.applied_at || row.confirm_state || row.confirmed_at || row.submitted_at) return null;
  if (sentPerhaps(row) || !mayOfferAgain(row)) return null;
  const at = Date.parse(row.updated_at ?? "");
  if (!Number.isFinite(at)) return null;
  const note = String(row.last_error ?? "");
  const ats = String(row.ats ?? "none");
  return fixes.find((f) => f.note.test(note) && f.ats.test(ats) && at < Date.parse(f.at) && row.reoffered_for !== f.key) ?? null;
}

/** The words the employer-wide human-check rule (apply.mjs) sets a queued posting out with. */
export const SET_OUT_MARK = "This employer's portal asked for a human check on";

/**
 * A posting offered once after a fix for an unseen human check that the
 * employer-wide human-check rule then set out again before any attempt:
 * its employer's "established" checks were the very stops the fix answered
 * (30 Nov, 16:00 round: the eleven Eightfold postings offered for
 * door-email-step, all set back out unopened within the same round). Put
 * back once more under the same fix, never one attempted since its offer,
 * one with a press on record, or one set out long after it was offered.
 * Returns the fix, or null.
 */
export function setOutAfterOffer(row, fixes = UNPROVEN) {
  if (!row || row.status !== "needs_help" || row.help_reason !== "captcha") return null;
  if (!String(row.last_error ?? "").startsWith(SET_OUT_MARK)) return null;
  if ((row.attempts ?? 0) !== 0) return null;
  if (row.applied_at || row.confirm_state || row.confirmed_at || row.submitted_at) return null;
  if (sentPerhaps(row) || !mayOfferAgain(row)) return null;
  const fix = fixes.find((f) => f.key === row.reoffered_for);
  if (!fix) return null;
  const off = Date.parse(row.reoffered_at ?? "");
  const up = Date.parse(row.updated_at ?? "");
  if (!Number.isFinite(off) || !Number.isFinite(up) || up < off || up - off > 2 * 86_400_000) return null;
  return fix;
}

/** The fix whose stop a marked posting's note is, by its words and portal alone (no date), or null. */
export function fixFor(job, fixes = REFIXED) {
  const note = String(job?.last_error ?? "");
  if (!note.includes(MARK)) return null;
  const ats = String(job?.ats ?? "none");
  return fixes.find((f) => f.note.test(note) && f.ats.test(ats)) ?? null;
}

/** The fix a marked posting is to be offered once more for, or null. Never one it was offered for already. */
export function refixedStop(job, fixes = REFIXED) {
  const note = String(job?.last_error ?? "");
  if (!note.includes(MARK)) return null;
  const at = Date.parse(job?.updated_at ?? "");
  if (!Number.isFinite(at)) return null;
  const ats = String(job?.ats ?? "none");
  return fixes.find((f) => f.note.test(note) && f.ats.test(ats) && at < Date.parse(f.at) && job?.reoffered_for !== f.key) ?? null;
}

/**
 * Whether a marked posting's record allows it to be offered again at all:
 * parked for one of the stops retried after a change, and nothing on it
 * saying its Submit was, or may have been, pressed (no send, no receipt
 * state, no press written down, nothing in its note: submitgate.mjs). The
 * same conditions apply.mjs asks of the database, asked again of each row.
 */
export function markedOfferable(row) {
  if (!row || (row.status !== undefined && row.status !== "needs_help")) return false;
  if (!RETRYABLE_PARKED.includes(String(row.help_reason ?? ""))) return false;
  if (!String(row.last_error ?? "").includes(MARK)) return false;
  // A send held as uncertain (jobs.send_hold, where the row carries it; the database refuses its requeue too).
  if (row.send_hold) return false;
  if (row.applied_at || row.confirm_state || row.confirmed_at || row.submitted_at) return false;
  return !sentPerhaps(row) && mayOfferAgain(row);
}

/**
 * A stop by its kind only, for the reports: never its words, which can
 * name an employer. `fix` given: whether it is the very stop that fix was
 * made for.
 */
export function stopClass(row, fix = null) {
  const note = String(row?.last_error ?? "");
  const why = String(row?.help_reason ?? "");
  if (fix && fix.note.test(note)) return "the same stop as before";
  if (why === "unconfirmed") return "Submit pressed, no confirmation (held)";
  if (why === "interrupted") return "run stopped while in hand (held)";
  if (/^Gave up after \d+s/.test(note)) return "time budget";
  if (/unavailable for the moment|maintenance/i.test(note)) return "portal down";
  if (why === "captcha") return "human check";
  if (why === "email_verification") return "emailed code or link";
  if (/security question/i.test(note)) return "security questions";
  if (why === "login" || /sign-in|sign in|registration|create account|password/i.test(note)) return "sign-in or registration";
  if (why === "no_form" || /^Never reached an application form/.test(note)) return "no form";
  if (/^No submit button found/.test(note)) return "no submit button";
  if (why === "incomplete") return "questions without an answer on file";
  if (why === "validation_error" || why === "error") return "error";
  return why || "other";
}

/**
 * Every fix accounts for its backlog (pre-flight P1-A: the fixes of 2 Dec shipped with no entry above, and
 * the postings that provoked them stayed parked). Two lists a unit check holds against the code:
 *
 *   FIXTURE_BACKLOG  every selftest fixture group (the words before the first colon or comma of a case's
 *                    name), with how many cases it has: the REFIXED / UNPROVEN keys its fix is registered
 *                    under, or `none` with the reason no parked posting waits on it. A new fixture, or a
 *                    new group, fails the check until this list says which.
 *   MODULE_BACKLOG   every file whose change puts parked postings back (apply.mjs APPLYING_CODE): the
 *                    same. A new fix module fails the check until it is listed.
 */
const CAPABILITY = "a capability or a safeguard's fixture, not the fix of a recorded stop: no posting is marked on a note it changes";
const UNMARKED = "its stops are not among those marked as repeated (not RETRYABLE_PARKED, or held for the person): the commit-time requeue and the person's own answer reach them";
export const FIXTURE_BACKLOG = {
  "paylocity": { n: 10, none: "Paylocity's adapter as first built (no parked Paylocity posting predates it); its one later stop fix is under 'paylocity how heard'" },
  "ukg account": { n: 8, none: "UKG accounts are the owner's decision (UKG_ACCOUNTS off): their postings wait on that, never on a retry" },
  "fault": { n: 7, none: CAPABILITY },
  "ashby per employer": { n: 2, none: "asr/un: the postings handed over unopened by the whole-system rule are offered again by the applier itself under HANDOFF_MODE=employer (apply.mjs, never one opened or pressed); the gate itself parks nothing it pressed" },
  "ashby": { n: 7, none: "Ashby is handed over at Submit (HANDOFF_SYSTEMS): held by the owner's setting, offered by the applier once no setting names the system" },
  "former default": { n: 6, none: UNMARKED },
  "readback": { n: 6, refixed: ["greenhouse-phone-country", "readback-required", "greenhouse-phone-legend"] },
  "pinpoint": { n: 4, refixed: ["pinpoint-pick-lists"] },
  "workday": { n: 3, none: CAPABILITY },
  "workday questions": { n: 1, refixed: ["workday-question-stops"] },
  "paylocity how heard": { n: 3, refixed: ["paylocity-how-heard"] },
  "fall-back reader": { n: 3, none: "the fall-back reader offers its own postings by its entry conditions (agent.mjs reofferable), not through this registry" },
  "check at Submit": { n: 3, none: "human checks are never retried as such (RETRYABLE_PARKED); capability changes offer once through humangate.mjs CAPABILITIES" },
  "board page": { n: 3, refixed: ["board-apply-link"] },
  "board form": { n: 3, none: CAPABILITY },
  "workday sign-in step": { n: 3, refixed: ["workday-account-step", "accounts-default-on"] },
  "ukg": { n: 2, none: "account recovery on a UKG board is the person's step (recovery_off): not a stop a retry changes" },
  "icims": { n: 2, refixed: ["icims-door", "door-email-step", "icims-frame-detached"] },
  // Its two fixes: labeltail.mjs changes what the answer pass settles (the pass releases those postings, answerback.mjs);
  // a school that is no college left empty (edublock.mjs schoolOf) is a stop naming a profile field's control.
  "realistic form": { n: 4, refixed: ["profile-field-controls"] },
  "profile controls": { n: 1, refixed: ["profile-field-controls"] },
  "workday late": { n: 2, refixed: ["workday-empty-screen", "workday-bare-step", "workday-header-only"] },
  "workday door": { n: 2, refixed: ["workday-blank-door"] },
  // asr/exe (historyaddress.mjs): Workday's work-experience Location was typed with the person's home town and sent;
  // now the role's own town, or held for research. It withholds a wrong answer: no posting was parked on it.
  "form recovery": { n: 3, refixed: ["format-refusal"] },
  "work history address": { n: 2, none: "a previous employer's address control is typed from the record or held for the program's research: it withholds a wrong answer (the home town in a past role's Location, sent before) and parks nothing a retry would change; the held postings go when the address is on file" },
  "long question": { n: 2, none: "a question read whole, and never answered from a word it holds: what it leaves open is a question, released by the person's answer or the answer pass, never by a retry" },
  "table form": { n: 1, none: CAPABILITY },
  "successfactors": { n: 1, refixed: ["sf-registration", "sf-walled"] },
  "stop": { n: 1, none: CAPABILITY },
  "security questions": { n: 1, refixed: ["security-questions"] },
  "regions form": { n: 1, none: CAPABILITY },
  "portal down": { n: 1, refixed: ["workday-maintenance"] },
  "plain form": { n: 1, none: CAPABILITY },
  "own site": { n: 1, refixed: ["board-signup-wall"] },
  "oracle": { n: 2, refixed: ["oracle-apply-now", "oracle-email-first", "oracle-terms-tick", "oracle-invisible-next"] },
  "lever choice cards": { n: 1, none: CAPABILITY },
  "lever cards": { n: 1, none: CAPABILITY },
  "iframe form": { n: 1, none: CAPABILITY },
  "hidden steps": { n: 1, none: CAPABILITY },
  "greenhouse board": { n: 1, none: CAPABILITY },
  "fall-back reader trial": { n: 1, none: "the trial puts its own lane's postings back for its run (apply.mjs trialPutBack)" },
  "evidence": { n: 1, none: "a sent-unconfirmed posting is never offered again" },
  "board route": { n: 1, none: CAPABILITY },
  "adp": { n: 1, none: "ADP's own sign-in is the person's (owner_signin): not a stop a retry changes" },
  "account": { n: 1, none: CAPABILITY },
};
const PART = "a part of the applier older than this list: its recorded stop fixes are the entries named under their fixture groups";
export const MODULE_BACKLOG = {
  "apply.mjs": { refixed: ["oracle-apply-now", "oracle-email-first", "board-apply-link", "security-questions", "workday-maintenance", "workday-account-step", "walled-not-tried", "accounts-default-on", "linkedin-na", "evening-round-stops", "linkedin-link-fallback", "oracle-emailed-code", "workday-question-stops", "phone-region-retype", "workday-education-years", "sf-accept-list", "oracle-terms-tick", "oracle-invisible-next"] },
  "humancheck.mjs": { refixed: ["icims-door", "door-email-step"] },
  "resumeread.mjs": { none: PART }, "sealed.mjs": { none: PART }, "answers.mjs": { none: PART }, "normalize.mjs": { none: PART },
  "tailor.mjs": { none: PART }, "ats.mjs": { none: PART }, "quality.mjs": { none: PART }, "candidate.mjs": { none: PART },
  "fromprofile.mjs": { none: PART }, "untrusted.mjs": { none: PART }, "geo.mjs": { none: PART }, "gone.mjs": { none: PART },
  "samejob.mjs": { none: PART }, "school.mjs": { none: PART }, "coverletter.mjs": { none: PART }, "boardroute.mjs": { refixed: ["board-apply-link"] },
  "pageshape.mjs": { none: PART }, "recovery.mjs": { none: PART }, "refixed.mjs": { none: "this registry itself" }, "submitgate.mjs": { none: "the press guard: it only ever withholds an offer" },
  "formkit.mjs": { none: PART }, "agent.mjs": { none: "the fall-back reader offers its own postings by its entry conditions (agent.mjs reofferable)" },
  "answerpath.mjs": { none: "answers: a posting stopped on a question is released by the answer (answerback.mjs), never by a retry" },
  "answerback.mjs": { none: "answers: the release itself" },
  "wording.mjs": { none: "answers: a posting stopped on a question is released by the answer (answerback.mjs), never by a retry" },
  "outbound.mjs": { none: "outbound protection only refuses; what it refuses is held, not retried" },
  "leftafter.mjs": { none: "a press that left the form is sent-unconfirmed: never offered again" },
  "signupwall.mjs": { refixed: ["board-signup-wall"] },
  "empwall.mjs": { refixed: ["invisible-check-press"] },
  "syshandoff.mjs": { none: "handed over at Submit by the owner's setting (HANDOFF_SYSTEMS), offered when the setting changes" },
  "signinstep.mjs": { refixed: ["workday-account-step"] },
  "prose.mjs": { none: "written answers: released by the answer path, never by a retry" },
  "formverify.mjs": { refixed: ["greenhouse-phone-country", "readback-required", "greenhouse-phone-legend"] },
  "phonecountry.mjs": { refixed: ["greenhouse-phone-legend"] },
  // The owner's rules (5 Dec 2026): a change to the wordings they read answers questions a parked posting stopped on.
  "ownerrules.mjs": { refixed: ["owner-rule-wordings", "evening-round-stops", "owner-rules-six-dec"] },
  // Rehearsal 47014667255: the list was chosen and judged "did not take"; no stop names it. What it changes for a
  // parked posting is the same stop greenhouse-phone-legend offers (the choice is now noted for the read-back).
  "picktaken.mjs": { refixed: ["greenhouse-phone-legend"] },
  "formrecover.mjs": { refixed: ["format-refusal"] },
  "historyaddress.mjs": { none: "a previous employer's address control named and held as the program's research, never a question; typed only from the person's record: it releases nothing a retry would, and withholds the home town from a past role's Location" },
  "prosequestion.mjs": { none: "a question in words is no longer answered from a word it holds: it only withholds a wrong answer; what it leaves open is a question, released by the person's answer (answerback.mjs), never by a retry" },
  "unknowncap.mjs": { none: "how many of a screen's unknown questions are handed to the person: the postings it helps are stopped on a question and released by the person's answer (answerback.mjs), never by a retry" },
  "priorapply.mjs": { none: "prior-employment answers: released by the answer path (answerback.mjs) under the person's confirmed statement" },
  "blankscreen.mjs": { refixed: ["workday-empty-screen", "workday-bare-step", "workday-header-only", "workday-blank-door"] },
  "bannerchoice.mjs": { none: "which button of a cookie banner is pressed; off unless BANNER_PREFER_DECLINE=1, and with it off nothing changes: no stop is named for it" },
  "phasecap.mjs": { refixed: ["signin-time-limit"] },
  "labeltail.mjs": { none: "a question read without the control's machine names after it: the postings it helps are stopped on a question and released by the answer pass (answerback.mjs), never by a retry" },
  "edublock.mjs": { refixed: ["profile-field-controls"] },
  "fillerrors.mjs": { none: "it only counts what the fill path could not do and changes no outcome: no stop becomes passable by it" },
  "legalguard.mjs": { none: "the guard only withholds a guessed answer: a posting it stops waits for the person's own answer and is released by the answer path; no stop becomes passable by a retry" },
};

/**
 * What the two lists leave unaccounted for, given the selftest's source and the applier's file list: an
 * array of sentences, empty when every fix names its backlog. Pure (unit.mjs).
 */
export function unaccounted(selftestSource, applyingCode, { fixtures = FIXTURE_BACKLOG, modules = MODULE_BACKLOG, keys = [...REFIXED, ...UNPROVEN].map((f) => f.key) } = {}) {
  const out = [];
  const known = new Set(keys);
  const sound = (name, e) => {
    if (!e) return `${name}: not listed`;
    const named = Array.isArray(e.refixed) && e.refixed.length > 0;
    const reasoned = typeof e.none === "string" && e.none.trim().length >= 20;
    if (named === reasoned) return `${name}: names neither (or both of) a registered fix and a reason no parked posting waits on it`;
    const lost = named ? e.refixed.filter((k) => !known.has(k)) : [];
    return lost.length ? `${name}: names ${lost.join(", ")}, which the registry does not hold` : null;
  };
  const groups = {};
  for (const m of String(selftestSource ?? "").matchAll(/^\s+name: "([^":,]{1,40})[:,]/gm)) groups[m[1]] = (groups[m[1]] ?? 0) + 1;
  const cases = (String(selftestSource ?? "").match(/^\s+name: "/gm) ?? []).length;
  const grouped = Object.values(groups).reduce((a, b) => a + b, 0);
  if (grouped !== cases) out.push(`selftest: ${cases - grouped} case(s) whose name begins with no group`);
  for (const [g, n] of Object.entries(groups)) {
    const bad = sound(`fixture group "${g}"`, fixtures[g]);
    if (bad) out.push(bad);
    else if (fixtures[g].n !== n) out.push(`fixture group "${g}": ${n} case(s) in the selftest, ${fixtures[g].n} accounted for (a fixture added for a fix names its registry entry, or why no parked posting waits on it)`);
  }
  for (const g of Object.keys(fixtures)) if (!groups[g]) out.push(`fixture group "${g}": listed, not in the selftest`);
  for (const f of applyingCode ?? []) { const bad = sound(`applying module ${f}`, modules[f]); if (bad) out.push(bad); }
  for (const f of Object.keys(modules)) if (!(applyingCode ?? []).includes(f)) out.push(`applying module ${f}: listed, not among the applier's files`);
  const used = new Set([...Object.values(fixtures), ...Object.values(modules)].flatMap((e) => e.refixed ?? []));
  for (const k of keys) if (!used.has(k)) out.push(`registered fix ${k}: named by no fixture group or module`);
  return out;
}
