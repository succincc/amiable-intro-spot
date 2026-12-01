
// ============================================================================
// apply.mjs — the cloud applier.
//
// Runs on GitHub Actions with Playwright. This is what makes the whole system
// work from a phone: you press a button in the panel, GitHub runs this, and
// applications get submitted. Your computer is never involved.
//
// Why GitHub Actions: it is the only free way to get a real browser running
// in the cloud on a schedule. Public repositories get unlimited runner
// minutes. No resume or personal data lives in this repo — everything is
// pulled from Supabase at runtime using a secret, so the repo can be public
// and still hold nothing about you.
//
// The field-matching logic below is deliberately the same approach as the
// Chrome extension: identify fields by the LABEL a human reads, not by CSS
// selectors, because every ATS uses different markup but all of them show a
// person "First Name".
// ============================================================================

import { passwordFits, makePassword } from "./passwords.mjs";
import { employmentVerdict } from "./employment.mjs";
import { postedFrom } from "./postdate.mjs";
import { systemWall, wallNote, sightingAt } from "./walls.mjs";
import { watchLeaving, nothingLeft } from "./leftafter.mjs";
import { signUpWall, SIGNUP_NOTE } from "./signupwall.mjs";
import { handoffSystems, handoffNote as systemHandoffNote, HANDED_BEFORE } from "./syshandoff.mjs";
import { visibleCaptcha, captchaSeen, checkNote, unsolvedCheckAtSubmit } from "./humancheck.mjs";
// What a plain request for a posting page says it is: an ordinary browser, as the resolver's does.
const DATE_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
import { countyOf } from "./geo.mjs";
import { signInStepShape, readSignInStep } from "./signinstep.mjs";
import { FIELD_SELECTOR, refusalNames, unanswered as unansweredOf, questionOf, confirmationAddress } from "./formkit.mjs";
import { stopItems as stopNoteItems } from "./stopnote.mjs";
import { commutableAnswer } from "./commutable.mjs";
import { wholeRefused } from "./wording.mjs";
import { readAgain, allRows } from "./pages.mjs";
import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import { phaseStart, phase, phaseEnd, phaseSummary } from "./phases.mjs";
import { AsyncLocalStorage } from "node:async_hooks";

import { chromium } from "playwright";

import { chooseOptions, generateAnswer, resumeFacts, modelSpent, isEmployerSpecific, onModelRequest, oneFactBox, askForAgent, modelKey, usePersonalFacts } from "./answers.mjs";
import { runAgent, fallbackFits, stackAnswersAll, agentOn, chainOf, allowedUrl, OBSERVED, sealedContext, rehearsalGate, privatesOf, filledNote, agentCounters, trialCap, trialReoffer, trialDecision, trialScope, trialDir, takeTrialSlot, COUNTED, AGENT_MARK } from "./agent.mjs";
import { laneKey, perAtsTally, requestParts } from "./lanecount.mjs";
import { holdToFixtures, fenceFor, fenceLine } from "./testfence.mjs";
import { protectContext, beforePress, outboundState, heldPress, bannerMayPress, bannerFacts, pageChain, outboundOutcome, outboundCounts, outboundForget, outboundLines, vendorHost } from "./outbound.mjs";
import { chooseByMeaning, fitAnswer, pickKey, topicOf, NEVER_MODEL, sponsorshipNowOrLater, memoryIndex, aboutEmployer, savedForEmployer } from "./options.mjs";
import { knowledgeAnswer, knowledgeBlocks, chooseKnown, buildKnowledge, knowledgeSummary, intelKind } from "./knowledge.mjs";
import { intelOn, makeLedger, noteWithAsks, stopBeforeSubmit, notUsedNow, tallyOf } from "./intel.mjs";
import { selfIdPrefs, maskSelfId, declines as declinesToSay } from "./selfid.mjs";
import { readRequirements } from "./requirements.mjs";
import { alignToPosting, composeAnswer } from "./ats.mjs";
import { tailorResume, rolesText, standardResume, arrangedResume, structureResume } from "./tailor.mjs";
import { buildRecord, smartTailor } from "./resumerecord.mjs";
import { craftResume } from "./resumecraft.mjs";
import { verifiedResume, withContact } from "./resumeverify.mjs";
import { resumeRecordOf, recordsForRun, premiumIfChosen, PERSON, RESUME_RECORDS, RESUME_CHECK } from "./resumemode.mjs";
import { MONTHS, parseFieldOfStudy, parseRoleDescription, parseSchoolFromResume, parseWorkFromResume, latestRoleFrom } from "./resumeread.mjs";
import { guardLogs, hideJob, secret, secretsIn, STATES } from "./quiet.mjs";
import { FRESH_DAYS } from "./fresh.mjs";
import { laneTiers, laneWindow, fastSince } from "./fastlane.mjs";
import { schoolNameOnly, schoolOption } from "./school.mjs";
import { fromProfile } from "./fromprofile.mjs";
import { ageFrom, ageThreshold, ageAnswer } from "./eligibility.mjs";
import { aboutUS, compoundAnswer, isCompound, sponsorshipAnswer, postingCountry, PERSONAL_FACT, WORK_AUTH, SPONSOR, GENERAL_YEARS, personOnly, machineAssumed } from "./screening.mjs";
import { resetRecently, ukgRecovery, ukgRecoveryOffNote } from "./recovery.mjs";
import { readShape, safeShape, isAdpHost, ADP_SIGNIN_NOTE, SECURITY_QUESTION_RE, SECURITY_QUESTIONS_NOTE } from "./pageshape.mjs";
import { isPaylocityHost, homeBox, fillHomeBox, paylocityChosen, fillBox, addressKind, historyBlockOf, historyEntryShapes } from "./paylocity.mjs";
import { rolesFrom, loadStored, enrich, addressFor, employerTag, employerKey } from "./employerhistory.mjs";
import { ukgStep, ukgAccountsAllowed, ukgTestRecord, THIRD_PARTY, HUMAN_CHECK, ukgStopNote } from "./ukgflow.mjs";
import { isSealed } from "./sealed.mjs";
import { parseRobots, allowed as robotsAllow } from "./robots.mjs";
import { useOwnKey } from "./ownkey.mjs";
import { provisionRound } from "./provision.mjs";
import { sealKeys, sealPasswordsIn, openPasswordsIn } from "./sealed.mjs";
import { isCoverLetter, writeCoverLetter } from "./coverletter.mjs";
import { jobKey } from "./samejob.mjs";
import { isBlocked, BLOCKED_REASON } from "./blocked.mjs";
import { sameAnswer, optionMeaning, placeOption, ageOption, answerIndex, groupWaiting, withRemembered, questionKey } from "./normalize.mjs";
import { confirmedQualifications, qualificationLines } from "./candidate.mjs";
import { GONE_RE, portalDown, PORTAL_DOWN_NOTE } from "./gone.mjs";
import { refixedStop, markedOfferable, unprovenOffer, setOutAfterOffer, SET_OUT_MARK, RETRYABLE_PARKED, MARK as REFIX_MARK } from "./refixed.mjs";
import { tidyWriting, unsupportedClaims, documentCheck, requirementReport } from "./quality.mjs";
import { BOARDS, boardOf, boardOfPosting, carriedAddress, systemOf, handoffRecord, handoffNote, boardSignInWrite } from "./boardroute.mjs";
import { heldFacts, asVerified, statementsFrom, statementAnswer, statementFor, noteWithFacts, factOfQuestion, PERSON_TOPIC, FACT_ITEM } from "./factgate.mjs";
import { deduce, deducePrior, statementsWithTimes, writtenSound } from "./answerpath.mjs";
import { answerableBack } from "./answerback.mjs";
import { verdictOf, rpcMissing, fallbackVerdict, heldOutcome, settleAfterPress, leftInHand, finalWords, FIELD_REFUSAL, gateSummary, PRESSING, NOT_PRESSED, mayOfferAgain, mayRetryMail, sentPerhaps, foundAlreadyApplied, FOUND_APPLIED } from "./submitgate.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
// Whose round this is, when the runner is doing somebody else's: see forusers.mjs.
const ACT_AS = process.env.AP_ACT_AS ? { "x-act-as": process.env.AP_ACT_AS } : {};
const AP_EMAIL = process.env.APPLYPILOT_EMAIL;
const AP_PASSWORD = process.env.APPLYPILOT_PASSWORD;
const MAX_JOBS = parseInt(process.env.MAX_JOBS || "25", 10);

// A lane may be one of several runners working the same kind of portal at
// once: "workday@1of3" is the second of three. Each takes its own employers
// — an employer always falls to the same runner — so that no two of them
// sign in to one portal, are emailed codes under one subject, or count the
// day's limit for one employer separately. Everything else reads the lane
// by its plain name.
export function shardOf(lane) {
  const m = String(lane ?? "").match(/^(.*)@(\d+)of(\d+)$/);
  return m && Number(m[3]) > 1 && Number(m[2]) < Number(m[3]) ? { lane: m[1], i: Number(m[2]), n: Number(m[3]) } : null;
}
export function shardFor(company, n) {
  let h = 5381;
  for (const ch of String(company ?? "").toLowerCase().trim()) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return h % n;
}
/**
 * Where an application that did not go was stopped. Five different causes
 * used to read as one count of "need you", and they call for five different
 * things: a fix here, an account, nothing at all, a different way in, or the
 * owner's own hand. Told apart by what was actually seen, and anything not
 * shown to be somebody else's is counted as this program's to fix.
 */
export function originOf(outcome) {
  const why = String(outcome?.help_reason ?? "");
  const note = String(outcome?.note ?? outcome?.skip_reason ?? "").toLowerCase();
  if (why === "captcha") return "a human check, seen on the page";
  // Pressed, and the portal answered with its own check: the portal's
  // decision, whether or not anything went (30 Nov: Ashby's 6 of 6 were
  // counted as this program's to fix).
  if (why === "unconfirmed" && /\(needs_help\/captcha\b/.test(String(outcome?.note ?? ""))) return "a human check, seen on the page";
  if (/no longer|closed|expired|not accepting|been filled|taken down|older than \d+ days|posting is gone/.test(note)) return "the listing has gone";
  if (/already applied/.test(note)) return "already applied";
  if (why === "owner_signin" || why === "assessment" || why === "private_detail") return "the owner's own step";
  if (why === "login" || why === "email_verification" || why === "registered") return "signing in to the portal";
  // A form that would not go past a screen over questions it names is the
  // form's own word about an answer, not a provider turning the visit away.
  // The two read alike ("the portal refused to move past this screen"), and
  // Workday applications waiting on the person's own answers were counted
  // as "the provider refused" (30 Nov 2026: 6 of 6 in one round).
  if (/the portal refused to move past this screen/.test(note)) return /no answer on file/.test(note) ? "a question nothing on file answers" : "a required answer missing or not taken";
  if (/http 4(0[13]|29)|refused|access denied|blocked|try again later|temporarily unavailable|too many requests/.test(note)) return "the provider refused";
  if (why === "unknown_question") return "a question nothing on file answers";
  // What a form said it still wanted, by name: a required box with nothing
  // on file to put in it is the owner's fact to give, once.
  if (/linkedin url|portfolio url|website url|cover letter/.test(note) && /\*/.test(note)) return "a fact only the owner has";
  if (why === "error" && /please select an option|\* \||\*$/.test(note)) return "a required answer nothing on file gives";
  if (why === "dry_run") return "a rehearsal";
  // A form that stopped on a required box left empty: sometimes a question
  // nothing on file answers (the person's to give), sometimes an answer
  // that was on file and that the form would not take (this program's).
  // The note does not say which, so it is not counted as either.
  if (why === "incomplete") return "a required answer missing or not taken";
  if (why === "interrupted") return "a run that stopped mid-way";
  if (outcome?.status === "skipped") return "passed over by a rule";
  return "this program's to fix";
}
const ORIGINS = {};

const SHARD = shardOf(process.env.ATS_ONLY);
// The lane as the workflow named it, shard and all, for the round's record
// (lanecount.mjs laneKey): two shards of one portal are two entries.
const LANE_NAME = process.env.ATS_ONLY || "all";
if (SHARD) process.env.ATS_ONLY = SHARD.lane;
/**
 * A round of the fast lane alone (fastlane.mjs; apply.yml fresh_only):
 * started by the hand-on after scoring, it claims only postings put up in
 * the last 48 hours and scored at or above the person's bar, and does none
 * of the once-a-round work — that is the timed round's, which still comes.
 */
const FRESH_ONLY = process.env.FRESH_ONLY === "true";
/** The one runner in a round that does what is done once a round. */
const LEADS_THE_ROUND = !FRESH_ONLY && (!process.env.ATS_ONLY || process.env.ATS_ONLY === "workday") && (!SHARD || SHARD.i === 0);
// Decided once in main(): the autopilot setting can turn it off for a
// scheduled run. applyToJob reads this binding, so there must not be a
// second copy of the decision floating around.
let DRY_RUN = process.env.DRY_RUN === "true";
/** The self-test only: a case that runs as a rehearsal (the owner's controlled UKG test). */
export function setDryRunForTests(on) { if (process.env.APPLY_SELFTEST === "1") DRY_RUN = !!on; }
/**
 * Contained on 30 Nov 2026: the engine's own browser has no outbound
 * control yet, and on synthetic hostile pages it let typed values reach
 * another site. Until that protection is in place, a production round
 * (apply.yml sets OWN_SITE_HOLD=1) does not open postings on an employer's
 * own site or a system nobody here knows; the known hiring systems'
 * lanes go on. They stay queued, untouched, attempts unspent.
 */
const OWN_SITE_HOLD = process.env.OWN_SITE_HOLD === "1";
/**
 * Hiring systems held the same way, by name (apply.yml HOLD_SYSTEMS, comma
 * separated). Ashby since 30 Nov 2026: its form answers the press of Submit
 * with a picture challenge, which is never got round, so every attempt left
 * an application of unknown fate that may never be sent again (9 of them).
 * Held until the engine can tell before pressing, or hands these over.
 */
const HOLD_SYSTEMS = new Set(String(process.env.HOLD_SYSTEMS ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean));
const heldSystem = (row) => HOLD_SYSTEMS.has(String(row?.ats ?? "").toLowerCase());
/**
 * The final Submit (submitgate.mjs). Set up in main(): whether the switch is
 * followed (watched), whether the database has begin_submit (rpc) and
 * jobs.submitted_at (column). Kept for the round: which postings had their
 * Submit pressed and when, which a worker gave up on (abandoned: their
 * Submit is never pressed after), and what was held at the button.
 */
/** Whether jobs.reoffered_for and reoffered_at are there (migration 20261129130000); asked in main(). */
const REOFFER_COLUMN = { on: false };
const SUBMIT = {
  watched: false,
  rpc: null,
  column: false,
  pressedAt: new Map(),
  abandoned: new Set(),
  stopSeenAt: null,
  stopHit: false,
  capHit: false,
  counts: { pressed: 0, stopped: 0, cap: 0, unknown: 0 },
};

/**
 * The profile's defaults held for the person's confirmation this round
 * (factgate.mjs; set up in main()): which, the statements they answered,
 * the profile as it is (full) and as the applier answers from it (masked).
 */
const HOLD = { marksRead: false, held: [], statements: {}, full: null, masked: null, more: { said: {}, at: {} }, marks: [] };

/**
 * Three questions that were answered for everybody (docs/DEFAULTS.md): "do
 * you meet the basic qualifications" (Yes), "is this pay acceptable" (Yes),
 * and voluntary self-identification (the form's own way of declining).
 * With the repository variable CANDIDATE_INTEL at 1 they are answered from
 * the posting's own words, the person's record and their standing choices
 * (knowledge.mjs, intel.mjs), and never by a default; otherwise as before,
 * and what would have been done is only counted.
 */
let INTEL = intelOn();
/** A form's own way of declining, chosen where nothing on file says: only while the old defaults stand. */
let DECLINE_BY_DEFAULT = !INTEL;
/** For the fixture applications (selftest.mjs), which try both ways in one run: the switch, set by hand. */
export function intelSwitch(on) {
  INTEL = on === undefined ? intelOn() : Boolean(on);
  DECLINE_BY_DEFAULT = !INTEL;
  return INTEL;
}
/**
 * The person's standing choices for self-identification (selfid.mjs; set
 * up in main(), and carried on the profile the applier answers from as
 * `selfid`, so a caller that hands the applier a profile hands them too).
 */
const SELF = { prefs: {} };
/** The posting each per-posting copy of the profile is for (forPosting): beside the profile, never in it. */
const POSTING = new WeakMap();
/** What the record said to the three questions on each posting's form this round (intel.mjs makeLedger). */
const LEDGERS = new Map();
const LEDGER = { paused: false, counted: new Set() };
const ledgerOf = (job) => {
  const k = job?.id ?? job;
  if (k === null || k === undefined) return null;
  if (!LEDGERS.has(k)) LEDGERS.set(k, makeLedger());
  return LEDGERS.get(k);
};

/**
 * Whether a saved answer is one this round does not use: not said by the
 * person (answers.provenance), to a question only they answer: a
 * statement's wording, a person-only topic, or a question about a held
 * fact. As the panel (src/lib/questionnaire.ts notTheirs) and the database
 * (question_person_only, migration 20261129170000) read it.
 */
function notTheirsNow(a) {
  const q = String(a?.question || a?.q_key || "");
  if (!q) return false;
  if (a?.provenance === "person" || (a?.provenance == null && /^about you:/i.test(q.trim()))) return false;
  if (statementFor(q) || PERSON_TOPIC.test(questionKey(q))) return true;
  const f = factOfQuestion(q);
  return Boolean(f && HOLD.held.includes(f));
}

/**
 * The held facts a stopped item waited on: those whose value on file the
 * applier's rules would have answered it from (answerQuestion, fieldValue,
 * lastResort), one fact at a time. Nothing is printed while they are asked.
 */
function heldFor(label, job) {
  if (!HOLD.held.length || !HOLD.full || !HOLD.masked) return [];
  const quiet = console.log;
  console.log = () => {};
  LEDGER.paused = true;
  try {
    const say = (pp) => {
      const own = forPosting(pp, job);
      const v = answerQuestion(label, own) ?? fieldValue(label, own) ?? lastResort(label, own, job) ?? null;
      return v === undefined ? null : v;
    };
    const now = say(HOLD.masked);
    if (String(now) === String(say(HOLD.full))) return [];
    return HOLD.held.filter((f) => String(say({ ...HOLD.masked, [f]: HOLD.full[f] })) !== String(now));
  } catch {
    return [];
  } finally {
    console.log = quiet;
    LEDGER.paused = false;
  }
}

/**
 * What the person is asked in place of a stopped item that is one of the
 * three former defaults (intel.mjs): from what the record said when the
 * form was answered, else from the item itself.
 */
function asksFor(item, job) {
  const led = LEDGERS.get(job?.id ?? job);
  const kept = led?.asksFor(item) ?? [];
  if (kept.length) return kept;
  if (!intelKind(item)) return [];
  LEDGER.paused = true;
  try {
    const k = knowledgeAnswer(String(item).replace(/ \[[^\][]*\]?$/, ""), [], knowCtx(forPosting(HOLD.masked ?? {}, job)));
    if (!k.intel) return [];
    // What the record left open; or, where it had an answer and the form
    // stopped on the question all the same, this posting's own question.
    return k.asks?.length ? k.asks : k.answer !== null && k.each ? [k.each] : [];
  } catch {
    return [];
  } finally {
    LEDGER.paused = false;
  }
}

if (!SUPABASE_URL || !ANON_KEY || !AP_EMAIL || !AP_PASSWORD) {
  console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, APPLYPILOT_EMAIL or APPLYPILOT_PASSWORD secret.");
  process.exit(1);
}

// Sign in as the panel user (RLS allows authenticated only; no service key exists on Lovable Cloud).
let ACCESS = "";
let REFRESH = "";
let EXPIRES = 0;
async function auth(body, grant) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, {
    method: "POST",
    headers: { apikey: ANON_KEY, ...ACT_AS, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Sign-in failed ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  ACCESS = j.access_token; REFRESH = j.refresh_token;
  EXPIRES = Date.now() + (j.expires_in - 120) * 1000;
}
await auth({ email: AP_EMAIL, password: AP_PASSWORD }, "password");
async function token() {
  if (Date.now() > EXPIRES) await auth({ refresh_token: REFRESH }, "refresh_token");
  return ACCESS;
}

// ---------------------------------------------------------------------------
// Supabase REST
// ---------------------------------------------------------------------------
// What a run spends, counted, for one line at its end: nothing can be made
// cheaper that was never measured.
const COST = { dbCalls: 0, dbMs: 0, dbByTable: {}, pdfs: 0, contexts: 0, started: Date.now() };
async function db(path, init = {}) {
  const t0 = Date.now();
  COST.dbCalls++;
  { const table = String(path).split("?")[0]; const k = `${init.method ?? "GET"} ${table}`; COST.dbByTable[k] = (COST.dbByTable[k] ?? 0) + 1; }
  // A read is asked again when the line dropped or the database was busy;
  // a write is not (pages.mjs says why).
  const isRead = !init.method || init.method === "GET";
  try { return isRead ? await readAgain(() => dbOnce(path, init)) : await dbOnce(path, init); } finally { COST.dbMs += Date.now() - t0; }
}
// Saved portal passwords are kept sealed where SEAL_KEY is set (sealed.mjs):
// sealed on the way in, opened on the way out, here and nowhere else, so
// every reader and writer of site_accounts below sees the password as it is.
let SEAL_KEYS = null;
const sealing = () => (SEAL_KEYS ??= sealKeys().catch(() => []));
async function sealAccountBody(init) {
  return { ...init, body: await sealPasswordsIn(init.body, await sealing()) };
}
async function dbOnce(path, init = {}) {
  // A job board's sign-in is never stored or changed (boardroute.mjs,
  // docs/BOARDS.md): refused here, before anything is sealed or sent.
  if (boardSignInWrite(path, init.method, init.body)) throw new Error("refused: a job board's sign-in is never stored");
  if (/^site_accounts\b/.test(String(path)) && init.method && init.method !== "GET") init = await sealAccountBody(init);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: ANON_KEY, ...ACT_AS,
      Authorization: `Bearer ${await token()}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`DB ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const text = await res.text();
  const rows = text ? JSON.parse(text) : null;
  if (Array.isArray(rows) && /^site_accounts\b/.test(String(path))) await openPasswordsIn(rows, await sealing());
  // What is read from where sign-ins and keys are kept is never printed.
  if (rows && /^(site_accounts|user_keys|google_tokens|call_keys)\b/.test(String(path))) secretsIn(rows);
  return rows;
}

const rpc = (fn, args = {}) =>
  db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

const patchJob = (id, patch) =>
  db(`jobs?id=eq.${id}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });

/**
 * Asked right before the final Submit of an application is pressed, by
 * every way an application is sent (the form filler, the job boards).
 *
 * The press is written down first, so that whatever happens after it — the
 * page hangs, the runner is killed, the confirmation is never read — the
 * record says Submit was pressed and the posting is never sent again. And
 * right before, the switch (on a run that follows it) and today's cap are
 * read again: off, or the cap used by what was pressed today, and the
 * button is not pressed; the posting goes back to the queue as it was.
 * With begin_submit (migration 20261129090000) all of it is one step under
 * the person's own lock, which every worker of every lane shares; without
 * it, the same questions one by one.
 *
 * { ok: true } to press; otherwise { ok: false, outcome } with the posting
 * not pressed (submitgate.mjs heldOutcome).
 */
async function beforeFinalSubmit(job, where = "form") {
  const id = job?.id;
  // A verified No to "do you meet the minimum qualifications" or "is this
  // pay acceptable" is never sent, as a No or as a Yes; and a question the
  // person asked to be asked about each time waits for them (intel.mjs).
  // Decided before anything is written down: nothing was pressed.
  if (INTEL) {
    const stop = stopBeforeSubmit(LEDGERS.get(id ?? job));
    if (stop) {
      used(stop.intelStop === "no" ? "application stopped before Submit: the truthful answer to a question of the form is a verified No" : "application waits at Submit: the person asked to be asked each time");
      console.log(stop.intelStop === "no" ? "    not sent: the record's answer to one of this form's questions is a verified No; the posting is set aside with the reason" : "    not sent yet: the person asked to be asked about a question of this form each time");
      return { ok: false, outcome: stop };
    }
  }
  // What was typed stays on the employer's and its hiring system's sites
  // (outbound.mjs): a form whose page has left them, or that would send to
  // another site, is never pressed and the gate never asked.
  {
    const why = await beforePress(job).catch(() => null);
    if (why) {
      heldPress(job, why);
      console.log("    not pressed: the form would leave the employer's and its hiring system's sites");
      return { ok: false, outcome: { status: "needs_help", help_reason: "error", note: why } };
    }
  }
  // A human check shown at Submit and not done (a reCAPTCHA checkbox, an
  // hCaptcha or Turnstile widget a person must operate): pressed over it,
  // the employer refused and the posting was filed as maybe sent (30 Nov:
  // greenhouse 13, ashby 8, own sites 8 held so). Not pressed and the gate
  // not asked: set out for the person. Never got round.
  for (const page of outboundState(job)?.pages ?? []) {
    const seen = await unsolvedCheckAtSubmit(page).catch(() => null);
    if (!seen) continue;
    used("application stopped before Submit: a human check is shown at Submit");
    console.log(`    not pressed: a human check is shown at Submit (${seen}); set out for the person`);
    return { ok: false, outcome: { status: "needs_help", help_reason: "captcha", note: `human check: ${seen}, shown at Submit and not done. Not pressed; apply yourself: the portal asks for a person here, and the form and the resume for this posting are ready.` } };
  }
  const hold = (verdict, why = "", keep = false) => {
    if (!keep) SUBMIT.pressedAt.delete(id);
    if (verdict === "stopped") { SUBMIT.counts.stopped++; SUBMIT.stopHit = true; SUBMIT.stopSeenAt ??= Date.now(); }
    else if (verdict === "cap") { SUBMIT.counts.cap++; SUBMIT.capHit = true; }
    else if (verdict === "unknown") SUBMIT.counts.unknown++;
    console.log(
      verdict === "stopped" ? "    prevented by STOP: autopilot is off, so Submit was not pressed; the posting is back in the queue"
      : verdict === "cap" ? "    held by the daily cap: what was pressed today has reached it, so Submit was not pressed; the posting is back in the queue"
      : verdict === "pressed" ? "    this posting's Submit was pressed before; not pressed again"
      : `    Submit not pressed (${verdict})${why ? `: ${why}` : ""}`,
    );
    used(`final Submit held at the button: ${verdict}`);
    return { ok: false, outcome: heldOutcome(verdict, where) };
  };
  if (!id) return hold("unknown", "no record to write the press on");
  if (STOPPING.at) return hold("stopping");
  if (SUBMIT.abandoned.has(id)) return hold("abandoned");
  if (SUBMIT.pressedAt.has(id)) return hold("pressed", "", true);
  // From here the press may happen: a worker that gives up on this posting
  // in the meantime files it as pressed (never the other way round).
  SUBMIT.pressedAt.set(id, Date.now());
  let verdict = "unknown";
  let why = "";
  STOPPING.inGate++;
  try {
    if (SUBMIT.rpc !== false) {
      try {
        verdict = verdictOf(await rpc("begin_submit", { p_job: id, p_watched: SUBMIT.watched }));
        SUBMIT.rpc = true;
      } catch (e) {
        if (SUBMIT.rpc !== true && rpcMissing(e?.message)) SUBMIT.rpc = false;
        else why = String(e?.message ?? e).slice(0, 90);
      }
    }
    if (SUBMIT.rpc === false) {
      try {
        let autopilot;
        if (SUBMIT.watched) {
          const [now] = (await db("profile?id=eq.1&select=autopilot")) ?? [];
          autopilot = now ? now.autopilot === true : undefined;
        }
        const day = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z").toISOString();
        const [cfg] = (await db("search_config?id=eq.1&select=daily_cap")) ?? [];
        const sent = Number(await rpc("applications_today"));
        const unconfirmed = ((await db(`jobs?help_reason=eq.unconfirmed&applied_at=is.null&updated_at=gte.${encodeURIComponent(day)}&select=id&limit=1000`)) ?? []).length;
        const pressing = ((await db(`jobs?status=eq.applying&help_reason=eq.${PRESSING}&id=neq.${id}&select=id&limit=1000`)) ?? []).length;
        const pre = fallbackVerdict({ watched: SUBMIT.watched, autopilot, cap: Number(cfg?.daily_cap ?? 50), pressedToday: sent + unconfirmed + pressing, marked: true });
        if (pre !== "go") verdict = pre;
        else {
          const marked = (await db(`jobs?id=eq.${id}&status=eq.applying`, {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({ help_reason: PRESSING, updated_at: new Date().toISOString() }),
          })) ?? [];
          verdict = marked.length ? "go" : "gone";
        }
      } catch (e) {
        verdict = "unknown";
        why = String(e?.message ?? e).slice(0, 90);
      }
    }
    // Told to stop while the press was being written down: it is certain no
    // click follows (the press is made only after this answer), so the mark
    // comes off again and the posting goes back as it was. Should this
    // process end first, the mark stays and the posting is held: the safe
    // side.
    if (verdict === "go" && STOPPING.at) {
      const back = await db(`jobs?id=eq.${id}&status=eq.applying`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "queued", help_reason: null, attempts: Math.max(0, (job.attempts ?? 1) - 1), ...(SUBMIT.column ? { submitted_at: null } : {}), last_error: heldOutcome("stopping").note, updated_at: new Date().toISOString() }),
      }).then(() => true, () => false);
      traceSubmit(id, back ? "unmarked" : "marked, not unmarked");
      console.log(`    told to stop while the press was being written down: not pressed${back ? "; the mark is taken off and the posting is back in the queue" : "; the mark stays, so it is held"}`);
      return hold("stopping");
    }
    if (verdict !== "go") return hold(verdict, why);
    // Given up on while the press was being written down: not pressed. (The
    // record says pressed, which errs the safe way: it is never sent again.)
    if (SUBMIT.abandoned.has(id)) { console.log("    the worker gave up on this posting at the Submit button; not pressed"); return { ok: false, outcome: heldOutcome("abandoned", where) }; }
    SUBMIT.counts.pressed++;
    SUBMIT.pressedAt.set(id, Date.now());
    traceSubmit(id, "marked");
    console.log(`    pressing the final Submit (${where}); the press is on the record first`);
    return { ok: true };
  } finally {
    STOPPING.inGate--;
  }
}
/** Whether this posting's final Submit was pressed (or may have been) in this run. */
const submitPressed = (job) => Boolean(job?.id) && SUBMIT.pressedAt.has(job.id);

// Told to stop (SIGTERM: a stopped round, `pkill -f apply.mjs`; SIGINT: a
// cancelled one). Playwright closes every browser on the signal and this
// process went on without them: a worker that reached its Submit button
// after that wrote the press down and then could not press, leaving a
// posting marked and never pressed, held as sent and unconfirmed (the
// killed-mid-submit defect). Now, once told: no press is written down and
// none is made; a press written down while the signal arrived is taken
// off again, the posting put back as it was, since it is certain no click
// followed; and the process ends as soon as no press is being written down
// (at most a few seconds). Whatever it had in hand otherwise is set out by
// the next run, as a stopped run's always is (submitgate.mjs leftInHand).
const STOPPING = { at: null, inGate: 0 };
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    if (STOPPING.at) return;
    STOPPING.at = Date.now();
    traceSubmit("-", `signal ${sig}`);
    console.log(`told to stop (${sig}): nothing more is pressed or taken in hand; ending once no press is being written down`);
    const end = setInterval(() => {
      if (STOPPING.inGate === 0 || Date.now() - STOPPING.at > 6000) { clearInterval(end); process.exit(sig === "SIGINT" ? 130 : 143); }
    }, 50);
  });
}
/**
 * The moments around a final Submit, for the end-to-end test only: with
 * SUBMIT_TRACE naming a file on this machine, one line per moment (the
 * posting's id, "marked" once the press is on the record, "click" as the
 * click is sent, "clicked" once it returns), written at once, so a runner
 * killed a moment later has left them. Nothing else, and nothing without it.
 */
function traceSubmit(id, step) {
  // The phases (phases.mjs): the form done once the press is on the record; the press itself once it returns.
  if (step === "marked") phase(id, "form filled");
  else if (step === "clicked") phase(id, "Submit returned");
  if (!process.env.SUBMIT_TRACE || !id) return;
  try { fs.appendFileSync(process.env.SUBMIT_TRACE, `${JSON.stringify({ id, step, at: Date.now() })}\n`); } catch { /* a trace is never a reason to stop */ }
}

/** Report status so the panel can show the cloud agent as alive.
 *
 * Without this the dashboard reads the `agent` table — written only by the
 * Chrome extension — and shows "offline" the whole time the cloud agent is
 * working, which looks exactly like the system being broken. */
/**
 * Give back the jobs this applier parked before its own last change.
 *
 * Nearly every job sitting in "needs you" was parked by a fault that has
 * since been fixed, and nothing ever offered it again: claim_next_job only
 * takes queued jobs, so each fix quietly helped future jobs and abandoned
 * the ones that provoked it. Forty-odd real postings rotted that way.
 *
 * Keying on the applier's own commit time makes this self-limiting. A
 * requeued job's updated_at moves to now, which is later than the commit, so
 * it is not offered again until a NEWER version of the applier exists — one
 * retry per job per fix, never a loop.
 */
// "login" joined once there was something new to try at a sign-in wall: the
// portal's own password reset. One attempt per portal per run, so a wall that
// still will not open costs one visit, not one per posting.
// (RETRYABLE_PARKED: refixed.mjs, where the reporters read it too.)
// The mark on a posting that showed no form after being offered again.
const NO_FORM_AGAIN = "[the same again after a retry: not retried again]";
/**
 * Whether a posting offered again stopped exactly where it stopped before:
 * the same reason (one of those retried after a change) and the same note.
 */
export function sameStopAgain(job, outcome) {
  if (!RETRYABLE_PARKED.includes(String(outcome?.help_reason ?? ""))) return false;
  const before = String(job?.last_error ?? "").replace(NO_FORM_AGAIN, "").replace(NOT_PRESSED, "").trim();
  const now = String(outcome?.note ?? "").trim();
  // The note as it is kept: a stop on a held default fact named as the fact.
  const kept = HOLD.held.length && outcome?.help_reason === "incomplete" ? noteWithFacts(now, (item) => heldFor(item, job)).trim() : now;
  // And one of the three former defaults named as what the person is asked (intel.mjs).
  const asked = INTEL && outcome?.help_reason === "incomplete" ? parkedOnAsks(kept, job).note.trim() : kept;
  return Boolean(before) && (before === now || before === kept || before === asked) && String(job?.help_reason ?? outcome.help_reason) === outcome.help_reason;
}
// Whether a posting parked as an error was in fact submitted and then left
// by the page (submitgate.mjs, where the reporters read it too).
export { sentPerhaps };
const SENT_PERHAPS_MARK = "[Submit was pressed and the page then left the form: filed as sent and unconfirmed, never sent again]";
// The files whose change is a reason to offer a parked posting again.
const APPLYING_CODE = ["apply.mjs", "humancheck.mjs", "resumeread.mjs", "sealed.mjs", "answers.mjs", "normalize.mjs", "tailor.mjs", "ats.mjs", "quality.mjs", "candidate.mjs", "fromprofile.mjs", "untrusted.mjs", "geo.mjs", "gone.mjs", "samejob.mjs", "school.mjs", "coverletter.mjs", "boardroute.mjs", "pageshape.mjs", "recovery.mjs", "refixed.mjs", "submitgate.mjs", "formkit.mjs", "agent.mjs", "answerpath.mjs", "answerback.mjs", "wording.mjs", "outbound.mjs", "leftafter.mjs", "signupwall.mjs", "syshandoff.mjs", "signinstep.mjs"];

/**
 * What shape each location field is in — never what it says.
 *
 * The state box turned out to hold a street address, and Booz Allen now
 * rejects every attempt with "Enter a postal code in the correct format",
 * so the rest of these are suspect too. This repository is PUBLIC and its
 * run logs are public with it, so this reports the shape of each value and
 * never the value: enough to see which box holds the wrong kind of thing.
 */
function profileShape(p) {
  const kind = (v) => {
    const t = String(v ?? "").trim();
    if (!t) return "empty";
    if (/^\d{5}(-\d{4})?$/.test(t)) return "a zip";
    if (/^\+?[\d\s().-]{7,}$/.test(t)) return "a phone number";
    if (STATE_NAMES[t.toUpperCase()]) return "a state code";
    if (Object.values(STATE_NAMES).some((n) => n.toLowerCase() === t.toLowerCase())) {
      return "a state name";
    }
    if (/^\d+\s+\S/.test(t)) return "a STREET ADDRESS";
    if (/^\d+$/.test(t)) return `${t.length} digits`;
    return `${t.length} chars of text`;
  };
  return {
    address: kind(p.address),
    city: kind(p.city),
    state: kind(p.state),
    postal_code: kind(p.postal_code),
    phone: kind(p.phone),
  };
}

/**
 * A trial of the fall-back reader takes only a posting the engine's own
 * filler stops on at one of the reader's entry conditions, and after a
 * round those are parked: the first rehearsal (30 Nov 2026, run
 * 46335145127) had two places and nothing waiting in its lane. So a trial
 * run puts back in the queue, for itself, a few of the owner's own parked
 * postings of its lane whose record is such a stop, the best match first
 * (agent.mjs trialReoffer: at most two for each place). The engine still
 * goes first on each; the reader takes one only where the engine stops
 * there again and a place is left.
 *
 * Never in a timed round, never another person's round, never a job
 * board's posting, never without a lane asked for, and never a posting
 * whose record says Submit was or may have been pressed, a send, or a
 * receipt (the conditions of every other offer: sentPerhaps, mayOfferAgain,
 * and the database's own submitted_at).
 */
async function requeueForTrial() {
  const cap = trialCap(process.env.AGENT_TRIAL);
  const lane = String(process.env.ATS_ONLY ?? "").toLowerCase().trim();
  if (!cap || !lane || FRESH_ONLY) return;
  const ofLane =
    lane === "none"
      ? "ats=is.null"
      : lane === "other"
        ? "ats=not.in.(workday,greenhouse,oracle,successfactors,ashby,lever,linkedin,indeed,ziprecruiter)&ats=not.is.null"
        : `ats=eq.${encodeURIComponent(lane)}`;
  const parked =
    (await db(
      `jobs?status=eq.needs_help&help_reason=in.(no_form,error,incomplete)&${ofLane}` +
        `&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}` +
        `&select=id,ats,url,apply_url,source,status,help_reason,last_error,applied_at,confirm_state,confirmed_at${SUBMIT.column ? ",submitted_at" : ""}&order=score.desc.nullslast&limit=200`,
    ).catch(() => null)) ?? [];
  const again = trialReoffer(parked, { mayOffer: (r) => !sentPerhaps(r) && mayOfferAgain(r) });
  if (!again.length) {
    console.log(`fall-back reader trial: of ${parked.length} parked posting(s) in this lane none is a stop the reader may take further with its Submit never pressed; nothing put back`);
    return;
  }
  const ok = await db(`jobs?id=in.(${again.map((r) => r.id).join(",")})&status=eq.needs_help${SUBMIT.column ? "&submitted_at=is.null" : ""}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status: "queued", attempts: 0, help_reason: null, updated_at: new Date().toISOString() }),
  }).then(() => true).catch(() => false);
  if (!ok) { console.log("fall-back reader trial: the parked postings could not be put back; nothing changed"); return; }
  used(COUNTED.trialPutBack, again.length);
  console.log(`fall-back reader trial: ${again.length} parked posting(s) of this lane put back in the queue for this run (each stopped at one of the reader's entry conditions, Submit never pressed; ${parked.length} looked at)`);
}

async function requeueStaleParked() {
  let since = null;
  try {
    // The last change to what fills in and sends an application — not the
    // last change to anything. A commit to a report, a workflow or a note
    // was putting every parked posting back in the queue to stop at the
    // same place again. (The checkout keeps enough history to tell; with
    // none, this is the time of the checkout's only commit, as before.)
    since = execSync(`git log -1 --format=%cI -- ${APPLYING_CODE.join(" ")}`, { encoding: "utf8", timeout: 10_000 }).trim()
      || execSync("git log -1 --format=%cI", { encoding: "utf8", timeout: 10_000 }).trim();
  } catch {
    /* a checkout without history; fall through and leave the backlog alone */
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(since ?? "")) {
    console.log("Could not read the applier's commit time, so parked jobs were left alone.");
    return;
  }

  // Postings filed as an error after their Submit was pressed and the page
  // left the form: refiled as sent and unconfirmed before anything is put
  // back, so they are never submitted again (two were, on 28 Nov).
  if (!DRY_RUN) {
    const perhaps = ((await db(`jobs?status=eq.needs_help&help_reason=eq.error&last_error=ilike.*${encodeURIComponent("page is loaded")}*&select=id,help_reason,last_error&limit=200`).catch(() => null)) ?? []).filter(sentPerhaps);
    let refiled = 0;
    for (const r of perhaps) {
      const ok = await db(`jobs?id=eq.${r.id}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ help_reason: "unconfirmed", last_error: `${String(r.last_error ?? "").slice(0, 200)} ${SENT_PERHAPS_MARK}`, updated_at: new Date().toISOString() }),
      }).then(() => true).catch(() => false);
      if (ok) refiled++;
    }
    if (refiled) { console.log(`refiled ${refiled} posting(s) parked as an error after their Submit was pressed and the page left the form: sent and unconfirmed, not offered again`); used("posting refiled as sent-unconfirmed: submitted, then the page left the form", refiled); }
  }

  let stale = ((await db(
    `jobs?status=eq.needs_help&help_reason=in.(${RETRYABLE_PARKED.join(",")})` +
      `&or=(last_error.is.null,last_error.not.like.*${encodeURIComponent("the same again after a retry")}*)` +
      // Nothing whose Submit was, or may have been, pressed: no send on
      // the record, no receipt state, no press written down
      // (submitgate.mjs mayOfferAgain reads the rest from the note).
      `&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}` +
      `&updated_at=lt.${encodeURIComponent(since)}&select=id,help_reason,last_error,applied_at,confirm_state,confirmed_at${SUBMIT.column ? ",submitted_at" : ""}&order=score.desc.nullslast&limit=200`,
  ).catch((e) => {
    console.log(`Looking for parked jobs failed: ${String(e?.message ?? e).slice(0, 120)}`);
    return null;
  })) ?? []).filter((r) => !sentPerhaps(r));
  const kept = stale.length;
  stale = stale.filter(mayOfferAgain);
  if (kept > stale.length) { console.log(`parked postings not offered again because their record says Submit was or may have been pressed: ${kept - stale.length}`); used("parked posting not offered again: Submit was or may have been pressed", kept - stale.length); }

  // Marked as stopping the same way twice, before a change made for that
  // very stop (refixed.mjs): offered once more, each, so the fix reaches
  // them. Once offered, their next word is newer than the fix.
  {
    const marked = ((await db(
      `jobs?status=eq.needs_help&help_reason=in.(${RETRYABLE_PARKED.join(",")})` +
        `&last_error=like.*${encodeURIComponent(REFIX_MARK)}*` +
        // As above: nothing whose Submit was, or may have been, pressed.
        `&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}` +
        `&select=id,ats,status,help_reason,last_error,updated_at,applied_at,confirm_state,confirmed_at${SUBMIT.column ? ",submitted_at" : ""}${REOFFER_COLUMN.on ? ",reoffered_for" : ""}&order=score.desc.nullslast&limit=1000`,
    ).catch(() => null)) ?? []).filter(markedOfferable);
    const again = marked.map((r) => [r, refixedStop(r)]).filter(([, f]) => f);
    if (again.length) {
      // One fix at a time, so each offer carries the fix it was made for
      // (jobs.reoffered_for, where the database has it): never offered
      // twice for one fix, and counted afterwards (recovered.mjs).
      const groups = new Map();
      for (const [r, f] of again) groups.set(f, [...(groups.get(f) ?? []), r.id]);
      let back = 0;
      const by = {};
      for (const [f, ids] of groups) {
        for (let i = 0; i < ids.length; i += 50) {
          const now = new Date().toISOString();
          const ok = await db(`jobs?id=in.(${ids.slice(i, i + 50).join(",")})&status=eq.needs_help`, {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ status: "queued", attempts: 0, help_reason: null, updated_at: now, ...(REOFFER_COLUMN.on ? { reoffered_for: f.key, reoffered_at: now } : {}) }),
          }).then(() => true).catch(() => false);
          if (!ok) break;
          const n = Math.min(50, ids.length - i);
          back += n;
          by[f.why.split(" (")[0].slice(0, 70)] = (by[f.why.split(" (")[0].slice(0, 70)] ?? 0) + n;
        }
      }
      if (back) { console.log(`offered once more, after a change made for the stop they were marked at: ${back} ${JSON.stringify(by)}${REOFFER_COLUMN.on ? "" : " (not written on the postings: jobs.reoffered_for is not in this database yet)"}`); used("marked postings offered once more after a fix for their stop", back); }
    }
  }
  // Filed as a human check nobody saw, where a later fix was for a cause of
  // this program's that looks the same (refixed.mjs UNPROVEN): offered once
  // each, never one pressed. iCIMS's email step, whose Next was pressed four
  // times empty before its door filled it (30 Nov).
  if (!DRY_RUN) {
    const unseen = ((await db(
      `jobs?status=eq.needs_help&help_reason=eq.captcha&last_error=like.${encodeURIComponent("The portal's first step ran its own")}*` +
        `&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}` +
        `&select=id,ats,status,help_reason,last_error,updated_at,applied_at,confirm_state,confirmed_at${SUBMIT.column ? ",submitted_at" : ""}${REOFFER_COLUMN.on ? ",reoffered_for" : ""}&limit=200`,
    ).catch(() => null)) ?? []).map((r) => [r, unprovenOffer(r)]).filter(([, f]) => f);
    let back = 0;
    for (const [r, f] of unseen) {
      const now = new Date().toISOString();
      const ok = await db(`jobs?id=eq.${r.id}&status=eq.needs_help&help_reason=eq.captcha${SUBMIT.column ? "&submitted_at=is.null" : ""}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "queued", attempts: 0, help_reason: null, updated_at: now, ...(REOFFER_COLUMN.on ? { reoffered_for: f.key, reoffered_at: now } : {}) }),
      }).then(() => true).catch(() => false);
      if (ok) back++;
    }
    if (back) { console.log(`offered once more, a human check nobody saw after a fix for a cause of this program's that looks the same: ${back}`); used("unseen human-check stops offered once more after a fix", back); }
    // Offered for such a fix and set straight back out by the employer-wide
    // human-check rule, unopened (refixed.mjs setOutAfterOffer): put back
    // under the same fix; that rule now passes over a posting offered for a fix.
    if (REOFFER_COLUMN.on) {
      const setOut = ((await db(
        `jobs?status=eq.needs_help&help_reason=eq.captcha&attempts=eq.0&reoffered_for=not.is.null&last_error=like.${encodeURIComponent(SET_OUT_MARK)}*` +
          `&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}` +
          `&select=id,ats,status,help_reason,last_error,attempts,updated_at,applied_at,confirm_state,confirmed_at,reoffered_for,reoffered_at${SUBMIT.column ? ",submitted_at" : ""}&limit=200`,
      ).catch(() => null)) ?? []).filter((r) => setOutAfterOffer(r));
      let again = 0;
      for (const r of setOut) {
        const ok = await db(`jobs?id=eq.${r.id}&status=eq.needs_help&help_reason=eq.captcha&attempts=eq.0${SUBMIT.column ? "&submitted_at=is.null" : ""}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "queued", help_reason: null, last_error: null, updated_at: new Date().toISOString() }),
        }).then(() => true).catch(() => false);
        if (ok) again++;
      }
      if (again) { console.log(`offered for a fix and set straight back out, unopened, by the employer-wide human-check rule: ${again} put back under the same fix`); used("re-offered postings set out unopened, put back under their fix", again); }
    }
  }
  // Parked because every free model was at its limit while a list question
  // waited on one (AI_SPENT_MARK): offered once more after six hours, its
  // attempts kept as they were, so one that keeps meeting a spent allowance
  // stops at three like any other.
  if (!DRY_RUN) {
    const waitedOn = ((await db(
      `jobs?status=eq.needs_help&help_reason=eq.incomplete&last_error=like.*${encodeURIComponent(AI_SPENT_MARK)}*` +
        `&applied_at=is.null&confirm_state=is.null&confirmed_at=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}` +
        `&updated_at=lt.${encodeURIComponent(new Date(Date.now() - 6 * 3_600_000).toISOString())}` +
        `&select=id,help_reason,last_error,applied_at,confirm_state,confirmed_at${SUBMIT.column ? ",submitted_at" : ""}&order=score.desc.nullslast&limit=200`,
    ).catch(() => null)) ?? []).filter((r) => !sentPerhaps(r)).filter(mayOfferAgain);
    let back = 0;
    for (let i = 0; i < waitedOn.length; i += 50) {
      const ids = waitedOn.slice(i, i + 50).map((r) => r.id);
      const ok = await db(`jobs?id=in.(${ids.join(",")})&status=eq.needs_help`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "queued", help_reason: null, updated_at: new Date().toISOString() }),
      }).then(() => true).catch(() => false);
      if (!ok) break;
      back += ids.length;
    }
    if (back) { console.log(`offered again, six hours after waiting on the free model allowance: ${back} posting(s)`); used("postings offered again after waiting on the free model allowance", back); }
  }
  if (!stale?.length) return;

  let done = 0;
  for (let i = 0; i < stale.length; i += 50) {
    const ids = stale.slice(i, i + 50).map((r) => r.id);
    const ok = await db(`jobs?id=in.(${ids.join(",")})`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status: "queued",
        attempts: 0,
        help_reason: null,
        updated_at: new Date().toISOString(),
      }),
    })
      .then(() => true)
      .catch((e) => {
        console.log(`putting parked jobs back in the queue failed: ${String(e?.message ?? e).slice(0, 120)}`);
        return false;
      });
    if (!ok) break;
    done += ids.length;
  }
  if (done) {
    console.log(`Requeued ${done} job(s) parked before the applier's last change.`); used("parked postings tried again after a change to the applying code", done);
  }
}

/**
 * Jobs parked because an emailed link or code had not arrived in time.
 *
 * The mail usually lands a minute after the run has moved on, and nothing
 * ever went back for it: the account sat registered and unverified, the
 * posting sat parked. Half an hour later the mail is in the inbox, so the
 * job is put back — with its count of attempts left as it is, so one that
 * keeps failing this way stops at three.
 */
async function requeueAwaitingMail() {
  const before = new Date(Date.now() - 30 * 60_000).toISOString();
  // Never one whose code was asked for after its Submit was pressed: that
  // application may be with the employer (submitgate.mjs mayRetryMail).
  const rows = ((await db(
    `jobs?status=eq.needs_help&help_reason=eq.email_verification&attempts=lt.3` +
      `&applied_at=is.null&confirm_state=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}` +
      `&updated_at=lt.${encodeURIComponent(before)}&select=id,help_reason,last_error,applied_at,confirm_state${SUBMIT.column ? ",submitted_at" : ""}&limit=50`,
  ).catch(() => null)) ?? []).filter(mayRetryMail);
  if (!rows?.length) return;
  const ok = await db(`jobs?id=in.(${rows.map((r) => r.id).join(",")})`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status: "queued", help_reason: null, updated_at: new Date().toISOString() }),
  })
    .then(() => true)
    .catch(() => false);
  if (ok) console.log(`Requeued ${rows.length} job(s) that were waiting on an emailed link or code.`);
}

const heartbeat = (patch) =>
  db("agent?id=eq.1", {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      last_seen: new Date().toISOString(),
      version: "cloud-agent",
      ...patch,
    }),
  }).catch(() => {});

// ---------------------------------------------------------------------------
// Field matching — shared logic with the extension.
//
// Word-boundary matching is not a nicety here. Plain substring matching put
// "FL" into "Are you legally authorized to work in the United States?"
// (because "state" is inside "States") and "Tampa" into "Race / ethnicity"
// (because "city" is inside "ethnicity"). Both went onto live applications.
// ---------------------------------------------------------------------------
let SAID_NO_ETHNICITY = false;

function has(label, ...needles) {
  return needles.some((n) => {
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![a-z])${escaped}(?![a-z])`, "i").test(label);
  });
}

/**
 * What a group of checkboxes or radios is actually asking, and what it offers.
 *
 * An individual box's label is an OPTION ("White or European"), not the
 * question; the question sits on the container. The completeness check keyed
 * groups by the name attribute, which on a Greenhouse demographic question is
 * "question_18670892008[]" — that identifies the field to the server and to
 * nobody else, so three runs reported a blocking field by a number.
 *
 * Climbs to the element that holds more than one box of the same name (or a
 * fieldset / role=group), then reads its legend, or its own text with every
 * option label subtracted out.
 */
const readGroupQuestion = (n) => {
  const name = n.getAttribute("name");
  let box = n.parentElement;
  for (let d = 0; box && d < 6; d++, box = box.parentElement) {
    const same = name
      ? box.querySelectorAll(`input[name="${name.replace(/["\\]/g, "")}"]`).length
      : 0;
    if (!(same >= 2 || box.tagName === "FIELDSET" || box.getAttribute("role") === "group")) {
      continue;
    }
    const options = Array.from(box.querySelectorAll("label"))
      .map((l) => (l.innerText || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 30);

    let ask = (box.querySelector("legend")?.innerText ?? "").replace(/\s+/g, " ").trim();
    if (!ask) {
      ask = (box.innerText || "").replace(/\s+/g, " ").trim();
      for (const t of options) if (t) ask = ask.split(t).join(" ");
      ask = ask.replace(/\s+/g, " ").trim();
    }
    // A Lever card (cards[<id>][fieldN]): the group's own list holds only
    // its options; the question is the card's label beside it.
    if (!ask) ask = leverCard();
    return { ask: ask.slice(0, 140), options, count: same };
  }
  // One tick box alone in a Lever card: the card's label is still its question.
  const card = leverCard();
  if (card) return { ask: card.slice(0, 140), options: [(n.closest("label")?.innerText ?? "").replace(/\s+/g, " ").trim()].filter(Boolean), count: 1 };
  return null;
  function leverCard() {
    const c = n.closest("li.application-question, .application-question");
    const lab = c?.querySelector(".application-label");
    if (!lab || lab.contains(n)) return "";
    const q = (lab.innerText ?? "").replace(/\s+/g, " ").replace(/[*✱]/g, "").trim();
    return q.length > 3 ? q : "";
  }
};

/**
 * "Do you live in any of the following states: …" — the form's own list
 * against the state on file. Answered only when the list is in the text
 * given and the state on file is one this can name. State codes count only
 * as capitals, so the text is wanted as the form wrote it.
 */
function livesInListedState(label, p) {
  // "Do you reside in the US?" A state on file that is one of the fifty (or
  // the District) says yes; anything else on file leaves it to the owner.
  if (/\b(do you|are you)\b[^?]{0,30}\b(live|reside|residing|located|based)\b[^?]{0,20}\b(in|within) the (u\.?s\.?a?\.?|united states)( of america)?\s*\*?\s*(\?|$)/i.test(String(label).trim().split(/\?/)[0] + "?")) {
    const st = String(p?.state ?? "").trim();
    const known = STATE_NAMES[st.toUpperCase()] || Object.values(STATE_NAMES).some((n) => n.toLowerCase() === st.toLowerCase());
    return known ? "Yes" : null;
  }
  if (!/\b(live|reside|residing|resident|located)\b[^?]{0,40}\bfollowing (states|locations)\b/i.test(String(label))) return null;
  const tail = String(label).split(/following (?:states|locations)/i)[1] ?? "";
  const mine = String(p?.state ?? "").trim();
  const code = STATE_NAMES[mine.toUpperCase()]
    ? mine.toUpperCase()
    : Object.keys(STATE_NAMES).find((k) => STATE_NAMES[k].toLowerCase() === mine.toLowerCase());
  if (!code) return null;
  // A list written small — "az, fl, ga, id" — is still a list of codes when
  // nearly every word in it is one.
  const words = tail.split(/[^A-Za-z]+/).filter(Boolean);
  const codes = words.filter((w) => w.length === 2 && STATE_NAMES[w.toUpperCase()]).map((w) => w.toUpperCase());
  const codeList = codes.length >= 3 && codes.length >= words.length * 0.7;
  const listed = Object.keys(STATE_NAMES).filter(
    (k) => new RegExp(`\\b${k}\\b`).test(tail) || (codeList && codes.includes(k)) || new RegExp(`\\b${STATE_NAMES[k]}\\b`, "i").test(tail),
  );
  return listed.length ? (listed.includes(code) ? "Yes" : "No") : null;
}

/**
 * The day the owner could start, from what the profile says: a date as a
 * date, "two weeks" as two weeks from today — the day of the application —
 * "immediately" as a few days on. Nothing where it says nothing that can be
 * read (two weeks out was assumed until 29 Nov): a start date is the
 * person's to give. Never a day that has passed.
 */
function startDateFrom(text, now = new Date()) {
  const DAY = 86_400_000;
  const t = String(text ?? "").trim().toLowerCase();
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 };
  const rel = t.match(/\b(\d{1,2}|a|an|one|two|three|four|five|six|eight)\s*-?\s*(day|week|month)s?\b/);
  if (rel) {
    const n = Number(rel[1]) || NUM[rel[1]] || 2;
    const per = rel[2] === "day" ? 1 : rel[2] === "week" ? 7 : 30;
    return new Date(now.getTime() + Math.min(n * per, 180) * DAY);
  }
  if (/\b(immediate(ly)?|asap|right away|now|any ?time)\b/.test(t)) return new Date(now.getTime() + 3 * DAY);
  const d = t ? new Date(text) : null;
  if (d && !Number.isNaN(d.getTime()) && d.getTime() > now.getTime()) return d;
  return null;
}

/** "Yes" or "No" to being eighteen, from a date of birth on file; null without one. */
function ageSays(p) {
  const age = ageFrom(p?.date_of_birth);
  return age === null ? null : age >= 18 ? "Yes" : "No";
}

/**
 * The person's own record for knowledge.mjs: the profile as it may be
 * answered from (held facts blank), the experience bank, and the answers the
 * person said (KNOW.answers, set in main()).
 */
const KNOW = { answers: [], search: null };
function knowCtx(p) {
  const job = p ? POSTING.get(p) : null;
  return {
    profile: p ?? {}, roles: ROLE_ROWS, answers: KNOW.answers, search: KNOW.search, company: p?.posting_company ?? "",
    // The three former defaults, from the posting's own words and the person's standing choices (intel.mjs).
    ...(INTEL ? { intel: true, posting: job ?? null, selfid: p?.selfid ?? SELF.prefs, seen: (q, lines, r) => seenIntel(job, q, lines, r) } : {}),
  };
}
/**
 * A parked posting's note as it is kept where a stopped item is one of the
 * three former defaults: each named as what the person is asked for it,
 * with what they asked to be asked about each time (intel.mjs
 * noteWithAsks). { note, asked }: asked are those questions, with the
 * form's own lines where it gave any.
 */
export function parkedOnAsks(note, job) {
  const led = LEDGERS.get(job?.id ?? job);
  const asked = [];
  const holds = led?.holds() ?? [];
  const named = noteWithAsks(note, (item) => { const a = asksFor(item, job); asked.push(...a); return a; }, holds);
  return { note: named, asked: [...asked, ...holds] };
}
/** What the record said to one of the three former defaults, kept for the posting and counted once a question. */
function seenIntel(job, q, lines, r, only = false) {
  if (LEDGER.paused || !r?.intel) return;
  if (!only) ledgerOf(job)?.note(q, lines, r);
  const mark = `${job?.id ?? ""}|${questionKey(q)}|${lines?.length ? 1 : 0}`;
  if (LEDGER.counted.has(mark)) return;
  LEDGER.counted.add(mark);
  if (LEDGER.counted.size > 20_000) LEDGER.counted.clear();
  const line = tallyOf(r, only);
  if (line) used(line);
}
/** While the old defaults stand: what the record would have said, counted and nothing else. */
function countOnly(label, p) {
  if (INTEL || LEDGER.paused || !intelKind(label)) return;
  try {
    const job = p ? POSTING.get(p) : null;
    const prefs = p?.selfid ?? SELF.prefs;
    const r = knowledgeAnswer(label, [], { profile: maskSelfId(p ?? {}, prefs), roles: ROLE_ROWS, answers: KNOW.answers, search: KNOW.search, company: p?.posting_company ?? "", intel: true, posting: job ?? null, selfid: prefs });
    seenIntel(job, label, [], r, true);
  } catch { /* counting must not change an answer */ }
}
// The last question the record was asked first, and whether it was one of
// the three former defaults: such a question is the record's alone, and no
// rule below it answers what the record left open.
const KNOWN_LAST = { label: null, p: null, intel: false };
const intelWaits = (label, p) => KNOWN_LAST.intel && KNOWN_LAST.label === label && KNOWN_LAST.p === p;
/** The record's answer to a question where it settles it (verified, derived or this employer's own); null otherwise. */
function knowledgeFirst(label, p) {
  KNOWN_LAST.label = label; KNOWN_LAST.p = p; KNOWN_LAST.intel = false;
  try {
    const k = knowledgeAnswer(label, [], knowCtx(p));
    if (k.intel) { KNOWN_LAST.intel = true; return k.answer ?? null; }
    countOnly(label, p);
    if (k.defer || k.answer === null || k.answer === undefined) return null;
    if (k.class !== "verified" && k.class !== "derived" && k.class !== "employer-specific") return null;
    return k.answer;
  } catch {
    return null;
  }
}

/** Questions the form is ASKING. Checked before field-name matching. */
function answerQuestion(label, p) {
  // "Veteran employment support agency" asks which agency sent a veteran, not
  // whether the applicant is one. The saved veteran answer is not an answer
  // to it, and no agency sent anyone.
  if (/veteran[^?]{0,40}\b(agency|organi[sz]ation|representative|program)\b/i.test(String(label))) return null;
  // What the record knows, first, where it settles the question (knowledge.mjs):
  // years over the dated jobs on file, a degree, a licence still in date, the
  // start the person gave against a deadline, two conditions one at a time.
  // The person's own answer to these very words still stands; anything the
  // record does not settle goes on to the rules below, as before.
  {
    const known = knowledgeFirst(label, p);
    if (known !== null) return known;
    // The posting's minimum qualifications, pay, voluntary self-identification
    // (intel.mjs): where the record leaves one open, no rule below answers it.
    if (intelWaits(label, p)) return null;
  }
  // Two questions in one ("Are you 18 or older and able to lift 50 lbs?"):
  // each condition weighed on its own, and never answered from the one the
  // record happens to hold (screening.mjs). Yes only where the record says
  // yes to every part; otherwise the person answers it as written.
  {
    const two = compoundAnswer(label, p);
    if (two.compound) return two.answer;
  }
  // What the profile itself settles — citizenship in each shape it is asked
  // in, the owner's links. The answers page was already answered this way;
  // a live form was not, and one stopped on "which, if any, of these
  // countries are you a citizen of" with the answer sitting in the profile.
  {
    const settled = fromProfile(label, p);
    if (settled) return settled;
  }
  // The work authorisation on file is for the United States: a question
  // about Canada or the UK is never answered from it (screening.mjs).
  if (has(label, "authorized to work", "legally authorized", "work authorization",
                 "legal authorization", "authorization to work", "authorised to work",
                 "eligible to work", "right to work") || WORK_AUTH.test(questionKey(label))) {
    if (!aboutUS(label, p)) return null;
    // "Authorized to work in the US without sponsorship?" is two facts: a
    // Yes only where the person is authorized and needs nobody's
    // sponsorship; authorized and needing it is a No (options.mjs).
    if (SPONSOR.test(questionKey(label))) {
      const auth = /^(y|true)/i.test(String(p.work_authorized ?? "").trim()) ? "Yes" : /^(n|false)/i.test(String(p.work_authorized ?? "").trim()) ? "No" : null;
      const free = sponsorshipNowOrLater(label, p);
      return auth === "No" ? "No" : auth === "Yes" && free ? free : null;
    }
    return p.work_authorized;
  }
  // "Are you currently in F-1 status or J-1 status to attend a university in
  // the US?" A citizen of the United States is in neither; for anybody else
  // it is theirs to say, and nothing is assumed (28 Nov: a Workday form
  // refused to move past it, unanswered).
  if (STUDENT_STATUS.test(String(label))) {
    return aboutUS(label, p) && /^united states/i.test(String(p.citizenship ?? "").trim()) ? "No" : null;
  }
  if (has(label, "sponsorship", "visa", "h-1b", "h1b", "work permit")) {
    // A citizen of the United States needs nobody's sponsorship to work in
    // it: where the box in the panel was left alone, the citizenship on
    // file answers. Both are about the United States only: "a UK visa" or
    // "to work in Canada" is never answered from them, and "can you work
    // here without sponsorship" is the same answer turned round
    // (screening.mjs).
    // "Do you currently require sponsorship?" is not answered Yes from a
    // Yes that may be about later (options.mjs sponsorshipNowOrLater).
    return sponsorshipNowOrLater(label, p);
  }
  // "Are you 18 or over?" has as many wordings as there are forms. Where the
  // panel holds no answer, a resume that shows a finished college degree
  // settles it; nothing else is taken as proof.
  // Any other age ("at least 21", "16 or older", "under 19?"): what the
  // record settles (eligibility.mjs: the date of birth, or a saved over-18
  // answer where that alone decides it), and otherwise nothing from here.
  {
    const q = ageThreshold(label);
    if (q && q.n !== 18) {
      const a = ageAnswer(label, p);
      if (a) return a;
    }
  }
  // Years of service or experience are not an age, whatever the number
  // ("employed for at least 18 years of service" was answered from over 18).
  if (ageThreshold(label)?.n === 18 || (has(label, "18 years", "over 18", "age of majority", "at least 18", "18 or over", "18 or older", "18 and over", "18 and older", "18+", "eighteen",
                 "age of 18", "18 or above", "18 and above", "under 18", "legal working age") &&
                 !/experience|worked|employment history|in business|in the industry|in this role|of service|\b18 ?(hours?|hrs|miles?|pounds?|lbs?|months?|credits?)\b/i.test(String(label)))) {
    const over = p.over_18 ?? ageSays(p) ?? (/\b(bachelor|associate|master)('?s)?\b|\bB\.?[AS]\.?\b|\bA\.?[AS]\.?\b/.test(String(p.resume_text ?? "")) ? "Yes" : null);
    // "Are you under the age of 18?" is the same question turned round.
    if (over != null && /\b(under|younger than|below|less than)\b[^.?]{0,24}\b(18|eighteen)\b/i.test(String(label))) {
      return /^(y|true)/i.test(String(over)) ? "No" : "Yes";
    }
    return over;
  }
  {
    const lives = livesInListedState(label, p);
    if (lives) return lives;
  }
  // "Please indicate the best way to reach you": by email, which is where
  // this whole system reads and answers.
  if (/best (way|method) to (reach|contact) you|preferred (method|way|means) of contact|how (should|may|can) we (reach|contact) you/i.test(String(label))) return "Email";
  // Sharing a personal social profile with an employer is nobody's default.
  if (/willing to share your (facebook|twitter|instagram|tiktok|x|social)/i.test(String(label))) return "No";
  if (has(label, "background check", "drug screen", "drug test")) return p.can_background_check;
  // "Do you reside within a commutable distance to one of the locations?": the posting measured inside the person's own radius (commutable.mjs).
  { const c = commutableAnswer(label, p ? POSTING.get(p) : null, KNOW.search?.radius_miles); if (c) return c; }
  // Commuting is the premise of this whole system — it only ever offers jobs
  // inside the radius the user set — so yes is their own stated position.
  if (has(label, "commute", "commuting")) return "Yes";
  // A blank preference blocks the whole application, so answer it the way
  // the search itself is set up — this system only ever offers jobs inside
  // the radius the user chose, so not relocating is already their position.
  // Recorded as a question either way, so it can be changed in the panel.
  // From the fact on file only: a relocation preference nobody confirmed is
  // held for the person (factgate.mjs), and nothing is assumed in its place.
  if (has(label, "relocate", "relocation", "relocating", "relocated")) return p.willing_to_relocate ?? null;
  if (has(label, "veteran", "protected veteran", "veterans", "military service")) {
    return p.veteran_status;
  }
  if (has(label, "disability", "disabled", "disabilities", "impairment")) {
    return p.disability_status;
  }
  // Asked of nobody's resume and never guessed: declined unless the owner
  // has saved an answer, which is looked up before this is reached.
  if (/transgender|sexual orientation|\blgbt/i.test(String(label))) return "Decline to self-identify";
  if (has(label, "gender", "genders", "sex", "pronouns", "gender identity")) return p.gender;
  // "Are you Hispanic/Latino?" is a yes/no question and the answer on file is
  // a race, so it was offered "White" against Yes / No / Decline. Only what
  // the profile actually says becomes a yes or a no; anything else falls
  // through to the race answer, which matches nothing there, and the
  // self-identification fallback then declines rather than guesses.
  //
  // Workday asks it on its own — "Hispanic or Latino?", Yes or No, required —
  // beside a separate race question. The standard categories are exclusive:
  // an answer on file of "White" is the category "White (Not Hispanic or
  // Latino)", so the applicant has already said no. That is their answer
  // being entered in the shape this form wants it, not a guess about them;
  // with nothing on file, or a declined answer, nothing is said here either.
  if (
    /\bare you (of )?(hispanic|latin)/i.test(String(label)) ||
    (/\b(hispanic|latin[oax]?)\b/i.test(String(label)) && !/\b(race|racial|ethnicit\w*|ethnic|background|heritage)\b/i.test(String(label)))
  ) {
    const r = String(p.race_ethnicity ?? "").toLowerCase();
    if (/not hispanic|non-?hispanic/.test(r)) return "No";
    if (/hispanic|latin/.test(r)) return "Yes";
    if (/\b(white|black|african|asian|native|pacific|islander|american indian|alaska|two or more|middle eastern)\b/.test(r)) return "No";
    // Said once: this is the one answer that only the owner can give.
    if (!SAID_NO_ETHNICITY) {
      SAID_NO_ETHNICITY = true;
      console.log(`    "hispanic or latino" has no answer on file — the profile's race/ethnicity is ${r ? "not one this can read as yes or no" : "empty"}`);
    }
    return null;
  }
  // "How would you describe your racial/ethnic background?" contains neither
  // the word race nor the word ethnicity, and those were the only two this
  // knew. Two rounds went into widget theories — a multi-select, an array
  // field — for a question the answer table had simply never matched.
  // Hispanic or Latino is its own question on most forms, and the race on
  // file does not answer it. From the owner's own answer in the profile:
  // a yes or a no where that is what is asked, the form's usual wording
  // where it offers a list of its own.
  if (p.hispanic_latino && has(label, "hispanic", "latino", "ethnicity") && !has(label, "race", "racial")) {
    const own = String(p.hispanic_latino);
    if (/^decline/i.test(own)) return "Decline to self-identify";
    const asksYesNo = /^\s*(are you|is your|do you)\b[^?]*\b(hispanic|latino)/i.test(String(label));
    if (asksYesNo) return /^y/i.test(own) ? "Yes" : "No";
    return /^y/i.test(own) ? "Hispanic or Latino" : "Not Hispanic or Latino";
  }
  if (has(label, "race", "racial", "ethnic", "ethnicity", "ethnic background",
                 "hispanic", "latino", "heritage")) {
    return p.race_ethnicity;
  }
  // "Are you a United States citizen?" from the citizenship in the profile.
  if (p.citizenship && /\b(u\.?s\.?a?\.?|united states)\s+citizen\b|\bcitizen of the (u\.?s\.?a?\.?|united states)\b/i.test(String(label))) {
    if (!aboutUS(label, p)) return null;
    return /^united states/i.test(String(p.citizenship)) ? "Yes" : "No";
  }
  // "Do you meet all of the basic qualifications for this role as specified
  // in the job description?" Applying is that assertion, and nothing reaches
  // this point that the scoring did not already judge a fit for the resume.
  if (/\bmeet (all (of )?)?the (basic|minimum|required) qualifications\b|\bmeet (all (of )?)?(the )?(basic|minimum) (qualifications|requirements)\b/i.test(String(label))) {
    return "Yes";
  }
  // "Were you referred by a current Carvana employee?" is yes or no. It was
  // being read as "how did you hear about us" and offered "Company website"
  // against Yes / No. Nobody referred an application found by a search.
  if (/\b(were|was|are|have) you (been )?referred\b|referred by (a|an) (current|existing)|encouraged? or refer(red)? you|refer(red)? you to apply/i.test(String(label))) {
    return "No";
  }
  // "If applicable, please provide the name of the person you are referred
  // by / related to": a box for a name, marked required whether or not it
  // applies. This program answers "were you referred" and "do you have
  // relatives here" with no; the name that goes with a no is "N/A". Two
  // Workday applications stopped on the box with everything else filled.
  // Only where the box is about a referral alone: whether a relative works
  // there is the person's to say (no rule answers it), so a box that also
  // asks for a relative's name is theirs too.
  if (/^\s*if (applicable|any|so|yes)\b[^.?]{0,90}\bname of the (person|employee|individual|team member)\b/i.test(String(label)) &&
      !/\b(relative|related|family|household)\b/i.test(String(label))) {
    return "N/A";
  }
  // The statements one answer of the person's settles for every wording
  // (factgate.mjs): never terminated, bound by no restrictive agreement,
  // never debarred, a resume listing every employer. Answered only from
  // what the person said in the review; until then such a question waits
  // for them.
  {
    const st = statementAnswer(label, p);
    if (st) return st;
  }
  // The answer path's deductions (answerpath.mjs): prior employment "Yes"
  // where the person's own work history names this employer, "No" only from
  // their resume_complete; a relative here, a citizenship of the countries
  // listed, from their one-time statements. Otherwise on, as before.
  {
    const d = deduce(label, { ...p, statements: { ...HOLD.more.said, ...(p?.statements ?? {}) } }, ROLE_ROWS, HOLD.more.at);
    if (d) { used("answered by the answer path's deduction"); return d.answer; }
  }
  // Asked a dozen ways, each naming the employer: "have you ever worked for
  // Airbnb", "have you ever been employed full-time at Block or its
  // subsidiaries", "have you ever provided any contract work for". Answered
  // "No" for everybody until 29 Nov. Whether a person worked for an
  // employer is theirs to say: from the statement above (the resume lists
  // every employer, and does not name this one), or from them, once per
  // employer (the questionnaire). Never assumed.
  if (has(label, "previously worked", "former employee", "worked here before",
                 "previously interviewed", "interviewed with", "previously applied",
                 "previously been employed", "ever worked for", "ever worked at",
                 "employed full-time at", "been employed at", "been employed by",
                 "provided any contract work", "contract work for", "worked as a contractor",
                 "currently or have you ever worked", "current or previous",
                 "current or former", "ever been, employed", "ever been employed",
                 "currently, or have you ever been", "previously employed",
                 "do you currently work for", "currently work for",
                 "currently working for", "currently working at", "currently employed by",
                 "currently employed at", "currently employed with", "current employee of")) {
    return null;
  }

  // Policies and attestations: a box that must be acknowledged before an
  // application can be submitted at all. Reading one and agreeing to it is
  // what applying through this portal means.
  if (has(label, "privacy policy", "privacy notice", "candidate privacy", "terms of use",
                 "attestation", "acknowledge", "i acknowledge", "i agree", "i certify",
                 "i confirm", "have read", "read and understood", "code of conduct")) {
    return "Yes";
  }

  // Recording and transcription during interviews. Declining it here means
  // the application cannot be submitted; it is consent to their process, not
  // to anything about the candidate.
  if (has(label, "transcription", "record the interview", "recording", "ai notetaker",
                 "interview process", "how we interview")) {
    return "Yes";
  }
  // The resume says whether they graduated; the degree reader already knows.
  if (has(label, "did you graduate", "graduated", "degree completed", "complete your degree")) {
    return highestDegree(String(p.resume_text ?? "")) ? "Yes" : null;
  }
  // A criminal record is the person's to state, never assumed: no answer
  // here, so the form asks them (the questionnaire) unless they said it.
  if (has(label, "convicted", "felony", "criminal", "conviction", "misdemeanor", "misdemeanour")) return null;
  // Non-compete, asked the long way round. Booz Allen words it "have you
  // entered into any agreement in connection with your current employment".
  // Answered "No" for everybody until 29 Nov; now from the person's own
  // statement (above) or by them.
  if (has(label, "non-compete", "noncompete", "restrictive covenant",
                 "entered into any agreement", "non-solicitation")) {
    return null;
  }

  // Post-government employment restrictions, which a federal contractor asks
  // of everyone and which apply only to former government employees.
  //
  // Zscaler's reads "Have you been involved in procurement or contract award
  // activities..." — the same screen for a seller to government. It is No for
  // anyone who has not worked in government, and that is checked against the
  // resume rather than assumed: where the resume mentions government work,
  // the question is left for the person.
  if (has(label, "federal government employment", "post-government",
                 "government employment", "federal employee", "public official",
                 "involved in procurement", "contract award", "government official",
                 "government employee", "procurement official", "contracting officer")) {
    // No only where the person said their resume lists every employer and
    // it shows no government work; a resume that may leave some out says
    // nothing either way.
    const worked = /\b(federal|government|municipal|state agency|department of|u\.?s\.? (army|navy|air force)|contracting officer|GS-\d)/i;
    if (worked.test(String(p.resume_text ?? ""))) return null;
    return p.statements?.resume_complete === "Yes" ? "No" : null;
  }

  // Working arrangements. The search only ever offers jobs inside the radius
  // the user set, so being able to work at one of them is their own position.
  // Travel is not: nothing on file says how much of it the person will do
  // ("up to 50%", overnight), so it is theirs to answer and was never
  // something applying already claimed.
  if (has(label, "willing to travel", "able to travel", "travel for business",
                 "travel requirement")) {
    return null;
  }
  // Where the work is: the search kept postings within the person's own
  // radius. How many days a week, or a hybrid schedule, is the person's
  // to say (a schedule: screening.mjs PERSONAL_FACT).
  if (has(label, "on-site", "onsite", "in the office", "work from the office") &&
      !has(label, "five days a week", "5 days a week", "hybrid schedule", "days per week", "days a week")) {
    return "Yes";
  }

  // Relatives or household members at the employer, a conflict of
  // interest, "any factors we should consider", and "to the best of your
  // knowledge, are you...": each answered "No" for everybody until 29 Nov.
  // Each is a disclosure only the person can make, once per wording and
  // employer (the questionnaire); nothing here answers it.
  if (has(label, "relatives", "family members", "related to anyone", "immediate family",
                 "any factors", "anything else we should", "any other information",
                 "to the best of your knowledge", "best of my knowledge", "are you aware of")) {
    return null;
  }

  // Consent, which comes in two kinds and deserves opposite answers.
  // Being assessed is the point of applying; being marketed to is not.
  if (has(label, "use of ai", "ai tools", "ai matching", "automated assessment",
                 "process my personal information", "processing of my personal")) {
    return "Yes";
  }
  if (has(label, "additional email", "marketing communications", "newsletter",
                 "talent community", "promotional")) {
    return "No";
  }

  // Regulatory screening, which a pharmaceutical employer asks a dozen ways.
  //
  // Each asks whether something adverse is true of the candidate, and the
  // truthful answer for nearly everyone is no — "debarment proceedings
  // pending" is the same question as "are you debarred", and missing the
  // noun form left it unanswered through four runs.
  // Answered "No" for everybody until 29 Nov; now from the person's own
  // statement (debarment, above) or by them, once per wording.
  if (has(label, "debarred", "debarment", "excluded", "exclusion list", "sanctions", "ofac",
                 "appeared on the", "disqualified", "pending inquiry", "licensing board",
                 "governmental entity", "investigated", "restricted by", "suspended",
                 "revoked", "barred from")) {
    return null;
  }

  // Asked by every pharma employer, and the resume is what knows.
  // A licence the resume names is a yes; one it does not name is the
  // person's to answer, never a no on their behalf.
  if (has(label, "licensed physician", "licensed healthcare", "medical license",
                 "licensed practitioner")) {
    return /\b(m\.? ?d\.?|physician|doctor of medicine)\b/i.test(String(p.resume_text ?? ""))
      ? "Yes"
      : null;
  }
  // The answer on file, or nothing: a background check is never assumed passable.
  if (has(label, "background check", "reference check", "drug screening")) {
    return p.can_background_check ?? null;
  }
  return null;
}

/**
 * One component of a date, because Workday splits a date into three boxes.
 *
 * "When are you available to start" came back as three required items —
 * dateSectionMonth-input, dateSectionDay-input, dateSectionYear-input — and
 * a rule returning "12/08/2026" filled none of them with anything usable.
 */
function datePart(label, d) {
  const l = String(label ?? "");
  const pad = (n) => String(n).padStart(2, "0");
  if (/datesectionmonth|\bmonth\b/i.test(l)) return String(d.getMonth() + 1);
  if (/datesectionday|\bday\b/i.test(l)) return String(d.getDate());
  if (/datesectionyear|\byear\b/i.test(l)) return String(d.getFullYear());
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
}

function fieldValue(label, p) {
  if (has(label, "first name", "given name", "forename")) return p.first_name;
  if (has(label, "last name", "surname", "family name")) return p.last_name;
  if (has(label, "preferred name", "nickname")) return p.preferred_name || p.first_name;
  if (has(label, "full name", "your name", "legal name")) return p.full_name;
  // Workday repeats a label into its own id, so a bare signature box reads
  // "name name name" and matched none of the rules above it.
  if (/^(name ?)+$/.test(String(label).trim())) return p.full_name;
  // Ashby calls its one name box "Name" on some boards and "Full Name" on
  // others; the box itself is the same, and says so in its id. Ten forms in
  // a row stopped with every other field filled and this one empty.
  if (/_systemfield_name\b/.test(String(label))) return p.full_name;
  if (has(label, "email", "e-mail")) return p.email;
  // Before the generic phone rule, which matches on "phone" and would put the
  // phone NUMBER into a country-code box and an extension box alike. Workday
  // asks for all three next to each other, so this ordering is the difference
  // between a complete form and two wrong answers.
  if (has(label, "country phone code", "phone code", "dial code", "country code")) {
    // The option reads "United States of America (+1)", so "United States"
    // leaves two countries matching and nothing for Enter to accept. Spell it
    // the way the list spells it.
    // The dialling code of the number on file: a number of ten digits, or
    // one that starts +1, is a North American one.
    const c = String(p.country ?? "").toLowerCase();
    const digits = String(p.phone ?? "").replace(/[^\d+]/g, "");
    const nanp = /^(\+?1)?\d{10}$/.test(digits);
    if (/^(us|usa|united states|united states of america)$/.test(c.trim()) || (!c && nanp)) {
      return "United States of America";
    }
    return p.country || null;
  }
  if (has(label, "extension")) return "";
  // "Phone Device Type" on Workday: Mobile, Home, Work, Pager, Fax. The
  // number on file is a mobile for virtually everyone, and leaving it blank
  // stopped a Johnson & Johnson application dead.
  if (has(label, "phone device type", "device type", "phone type")) return "Mobile";
  if (has(label, "phone", "mobile", "telephone", "cell", "contact number")) return p.phone;
  if (has(label, "linkedin")) return p.linkedin_url;
  if (has(label, "github")) return p.github_url;
  if (has(label, "portfolio", "website", "personal site")) return p.portfolio_url;
  // Specific before general, always. "Address" matches a label that also
  // says postal code, and the generic rule sitting first meant a street
  // address went into the zip box.
  if (has(label, "zip", "zipcode", "postal", "postalcode", "postcode")) return p.postal_code;
  // The county the person's own town is in, from the list of towns kept
  // with this program (geo.mjs): a fact about the town, not about them, and
  // nothing where the town's name stands for more than one county. A form
  // stopped on a required "County" with everything else filled.
  if (/^\s*(home |residence |your )?county\b(?! of (birth|citizenship))/i.test(String(label)) && !has(label, "country")) {
    return p.county || countyOf(p.city ?? p.home_city, p.state ?? p.home_state) || null;
  }
  if (has(label, "city", "town", "municipality")) return p.city;
  if (has(label, "state", "province", "region", "countryregion") && !has(label, "united states")) {
    return stateOf(p);
  }
  if (has(label, "street", "address line 1", "address 1", "addressline1")) return p.address;
  if (has(label, "address") && !has(label, "email", "e-mail")) return p.address;
  // Not "Are you legally authorized to work in the country where this job
  // is located?": a question to be answered yes or no, which the country on
  // file is not an answer to.
  if (has(label, "country") && !/^\s*(are|do|does|have|has|can|will|would|is|were)\b/i.test(String(label))) return p.country;
  // "What annual salary do you expect for this role? Please answer using the
  // currency applicable to the role location." It ends in the word location,
  // and was answered with the applicant's town on three Live Nation forms.
  // What a question asks comes before what it happens to mention.
  if (
    /\b(salary|compensation|pay)\b[^?]{0,60}\b(expect|expecting|expectation|looking for|seeking|require|desire|want)|\b(expect|desired|required|target|anticipated)\w*\s+(annual |base |total |yearly )*(salary|compensation|pay)\b/i.test(label)
  ) {
    return p.salary_expectation != null ? String(p.salary_expectation) : null;
  }
  if (has(label, "location") && !has(label, "relocate", "relocating", "salary", "compensation", "currency")) {
    return [p.city, p.state].filter(Boolean).join(", ");
  }
  // "Where have you most recently worked?" is the same question in a
  // sentence, and the resume on file answers it where the profile's own
  // field is empty.
  // A question to be answered yes or no is not one about who the employer
  // is, whatever it goes on to mention: "To your knowledge, do you or a
  // close relative…" was given the name of the last employer.
  const yesNoFirst = /^\s*(to (the best of )?your knowledge,?\s*)?(do|does|did|have|has|are|is|were|was|will|would|can|could)\b/i.test(String(label));
  if (!yesNoFirst && /\b(where|which company)\b[^?]{0,30}\bmost recent(ly)?\b[^?]{0,20}\b(work|employ)|\bmost recent (employer|company)\b|\bcurrent or (most recent|last|previous) (employer|company)\b/i.test(String(label))) {
    let from = null;
    try { from = (typeof WORK !== "undefined" && WORK?.company) || latestRoleFrom(null, p)?.company || parseWorkFromResume(p.resume_text)?.company || null; } catch { from = null; }
    // The roles the person has entered themselves: the one with no end, or
    // the one that ended latest. A resume without dates on it gave nothing.
    if (!p.current_company && !from && Array.isArray(ROLE_ROWS) && ROLE_ROWS.length) {
      const yearOf = (d) => Number(String(d ?? "").match(/(19|20)\d{2}/)?.[0] ?? 0);
      const current = ROLE_ROWS.find((r) => r.company && (!String(r.end_date ?? "").trim() || /present|current|now/i.test(String(r.end_date))));
      const latest = [...ROLE_ROWS].filter((r) => r.company).sort((x, y) => yearOf(y.end_date) - yearOf(x.end_date) || yearOf(y.start_date) - yearOf(x.start_date))[0];
      from = (current ?? latest)?.company || null;
    }
    if (!p.current_company && !from) {
      const r = String(p.resume_text ?? "");
      console.log(`    "most recently worked" has no answer: no current employer on file; the resume is ${r.length} character(s) with ${(r.match(/(19|20)\d{2}/g) ?? []).length} year(s) written in it, ${(r.match(/\n/g) ?? []).length} line break(s), and ${ROLE_ROWS.length} role(s) entered by hand`);
    }
    return p.current_company || from || undefined;
  }
  // Not where the label is a yes-or-no question that happens to name an
  // employer: "To your knowledge, do you or a close relative work for a
  // current employer of ..." was handed the applicant's own employer's name.
  const asksYesNo = /^\s*(to (the best of )?your knowledge,?\s*)?(do|does|did|have|has|are|is|were|was|will|would|can|could)\b/i.test(String(label));
  if (!asksYesNo && has(label, "current company", "current employer", "employer name", "company name")) {
    return p.current_company;
  }
  if (has(label, "current title", "current role", "job title", "position title")) return p.target_role;
  // The years on file are years of all work: the answer to "How many years
  // of experience do you have?", never to "...of retail experience" or "Do
  // you have at least 5 years of experience?" (a yes or a no, which the
  // rules for years give). As the panel and the database read it
  // (screening.mjs GENERAL_YEARS).
  if (has(label, "years of experience", "years experience", "how many years")) {
    return !asksYesNo && GENERAL_YEARS.test(questionKey(label)) ? p.years_experience : null;
  }
  if (has(label, "school", "university", "college")) return p.school;
  // "Have you completed a bachelor's degree?" wants a yes or a no, which the
  // yes/no rules give; only a question asking WHICH level gets the level.
  if (has(label, "degree", "education level", "highest level") && !/^\s*(have|has|do|did|are|were) you\b/i.test(String(label))) return p.education_level;
  // "desired BASE salary" is not "desired salary": has() matches whole words
  // in order, so the employer's extra word made the rule miss and the field
  // was left empty on an otherwise complete questionnaire.
  // Narrow, because the broad version answered "in the event an offer of
  // employment is made, ..." with "70000". A rule that fires on the word
  // salary alone will meet a yes/no question sooner or later.
  if (
    has(label, "desired salary", "desired base salary", "base salary", "salary expectation",
               "expected salary", "expected compensation", "salary requirement",
               "salary requirements", "desired compensation", "target salary",
               "desired pay", "expected pay") ||
    (/what (is|are) your/i.test(label) && has(label, "salary", "compensation", "pay"))
  ) {
    return p.salary_expectation != null ? String(p.salary_expectation) : null;
  }
  // "How much notice would you need before starting the position?"
  // From the start the person gave, in their own words where those are a
  // length of time or "immediately" ("2 weeks" was assumed for everybody
  // until 29 Nov); otherwise theirs to say.
  if (has(label, "notice period") || /\bhow (much|long)\b[^?]{0,30}\bnotice\b|\bnotice\b[^?]{0,40}\b(need|require|give|before starting)/i.test(label)) {
    const own = String(p.earliest_start ?? "").trim();
    if (/^(immediate(ly)?|asap|right away|now)$/i.test(own)) return "None";
    return /^(\d{1,2}|a|an|one|two|three|four|six|eight)\s*-?\s*(day|week|month)s?$/i.test(own) ? own : null;
  }

  // The signature block that closes a Workday application: a name typed as a
  // signature, and today's date beside it. Five required items stopped an
  // application that was otherwise finished.
  if (has(label, "signature", "signed by", "please type your name", "electronic signature") || /\bbefore signing\b|\bsign (below|here)\b|\btype your (full |legal )?name\b/i.test(String(label))) {
    return p.full_name;
  }
  if (/\bdate ?signed\b|datesignedon|date of signature|today'?s date|date on which you (have )?(read|agreed|acknowledg|review)/i.test(String(label))) {
    return datePart(label, new Date());
  }
  // "Available" is only a date when the question is about WHEN. Datadog asks
  // "In what cities are you available to work?" and this offered it
  // 12/08/2026 — the bare word matched and nothing asked what kind of
  // availability was meant. It found no such option and left the box empty,
  // which was luck rather than judgment.
  const asksWhereOrHow = /\b(city|cities|locations?|offices?|where|shifts?|days|hours|weekends?|evenings?|nights?|overtime|travel|relocat\w*|on-?site|hybrid|in-?person)\b/i.test(
    String(label),
  );
  if (
    !asksWhereOrHow &&
    (has(label, "start date", "when can you start", "available to start", "availability date",
                "date available", "earliest start", "when are you available") ||
      (has(label, "available", "earliest", "availability") &&
        /\b(start|date|when|begin|join|soon)\b/i.test(String(label))))
  ) {
    // From the start the person gave (a default nobody confirmed is held,
    // factgate.mjs); nothing where there is none to read.
    const when = startDateFrom(p.earliest_start);
    return when ? datePart(label, when) : null;
  }
  // Zscaler asks "How did you learn about this job?" — same question, and
  // "hear" was the only verb this knew.
  if (
    has(label, "how did you hear", "referral source", "referred by", "how did you learn",
               "how did you find", "where did you hear", "where did you find",
               "how did you come across", "how did you discover", "source of application")
    // "How did you first hear about <employer>?" — one word between "you"
    // and "hear", and a required box went empty on a form otherwise full.
    || /\b(how|where) did you (first|originally|initially) (hear|learn|find out|come across|discover)\b/i.test(String(label))
  ) {
    return "Company website";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Read a control's label the way a person reads it
// ---------------------------------------------------------------------------
// The label a human reads beside a field.
//
// This MUST be a real function, not a string. `element.evaluate("(el) => …")`
// evaluates the string to a function object, which cannot be serialised back
// across the boundary, so it returns undefined — every field on every ATS
// then counted as having no label, and the applier filled nothing, ever.
// Greenhouse was sending `aria-label="First Name"` the whole time.
const readLabel = (el) => {
  const parts = [];
  if (el.id) {
    const lab = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    if (lab) parts.push(lab.innerText);
  }
  const wrap = el.closest("label");
  if (wrap) parts.push(wrap.innerText);
  for (const a of ["aria-label", "placeholder", "name", "id", "data-qa", "title"]) {
    let v = el.getAttribute && el.getAttribute(a);
    if (!v) continue;
    // Workday names a field "section--field": "address--countryRegion" is
    // the STATE box, and pushing the whole id in put the word "address"
    // into the label of every field in that section. The lookup then
    // answered the state box, and the postal code box, with the street
    // address — which is why a portal kept rejecting "enter a postal code
    // in the correct format" against a profile that was perfectly correct.
    if (typeof v === "string" && v.includes("--")) v = v.split("--").pop();
    parts.push(v);
  }
  const lb = el.getAttribute && el.getAttribute("aria-labelledby");
  if (lb) {
    for (const id of lb.split(/\s+/)) {
      const n = document.getElementById(id);
      if (n) parts.push(n.innerText);
    }
  }
  // A form laid out as a table: the label is the cell before the box's own
  // ("First Name:" | [box]), with no `for` and no words in the box's cell.
  // Read by name alone ("f1"), a legacy careers page was sent with its
  // name, email and phone boxes empty (benchmark, 30 Nov).
  const cell = el.closest && el.closest("td, th");
  if (cell && !cell.innerText?.trim()) {
    const before = cell.previousElementSibling;
    const t = (before && !before.querySelector("input, select, textarea") ? before.innerText ?? "" : "").replace(/\s+/g, " ").trim();
    if (t.length > 1 && t.length < 120) parts.push(t);
  }
  let probe = el.parentElement;
  for (let d = 0; probe && d < 3; d++, probe = probe.parentElement) {
    const t = Array.from(probe.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .filter((x) => x.length > 2 && x.length < 160)
      .join(" ");
    if (t) {
      parts.push(t);
      break;
    }
  }
  let out = parts.join(" ").replace(/\s+/g, " ").replace(/\*/g, "").trim().toLowerCase();

  // Workday names a questionnaire field by GUID, so the walk above returns
  // "select one required 81f3933c840d10015472" and nothing a person could
  // answer. The question itself sits in the formField container around it —
  // the completeness check read "What is your desired base salary?* Error"
  // from exactly there. A long run of hex is the tell, and no ordinary label
  // has one.
  if (/[0-9a-f]{12,}/i.test(out) || !out) {
    const box = el.closest(
      '[data-automation-id^="formField"], [data-automation-id^="questionItem"], [data-automation-id^="question-"]',
    );
    if (box) {
      const q = (box.innerText || "")
        .replace(/\s+/g, " ")
        .replace(/\berror\b[\s\S]*$/i, "")
        .replace(/\bselect one\b/gi, "")
        .replace(/\*/g, "")
        .trim();
      if (q.length > 3) out = q.slice(0, 160).toLowerCase();
    }
  }
  // Lever's own questions ("cards"): the box says only "Type your response"
  // and cards[<id>][field0]; the question is the card's label beside it.
  // Two such boxes read as one unanswerable question (production, 30 Nov).
  // Boxes only: a radio's or tick's label is its option.
  if (/[0-9a-f]{12,}/i.test(out) && !/^(radio|checkbox)$/i.test(el.type ?? "")) {
    const card = el.closest("li.application-question, .application-question");
    const lab = card?.querySelector(".application-label");
    const q = ((lab ?? card)?.innerText ?? "").replace(/\s+/g, " ").replace(/[*✱]/g, "").trim();
    if (q.length > 3 && !/^type your response$/i.test(q)) out = q.slice(0, 160).toLowerCase();
  }
  return out;
};



// ---------------------------------------------------------------------------
// The resume file
// ---------------------------------------------------------------------------
//
// Scoring writes a tailored resume per job, as plain text. The applier used
// to write that straight to /tmp/resume_<id>.txt and attach it — a .txt file
// with no formatting at all.
//
// That is bad in two ways that are easy to miss. Plenty of ATS reject .txt
// outright, so the attachment silently fails. And where it is accepted, a
// recruiter opens an unformatted wall of text.
//
// Chromium is already running, so it can print a real PDF. No library, no
// service, no cost.

/**
 * Turn renderResume()'s layout back into markup.
 *
 * One column of real text under ordinary headings, which is what a screener
 * reads cleanly: no tables, no text boxes, no graphics. The look comes from
 * type and spacing alone — a strong name, one accent colour, dates set to
 * the right of each role.
 *
 * `pt` is the body size; everything else is sized from it, so the whole
 * sheet can be made a little smaller or larger to sit on exactly one page.
 */
function resumeHtml(text, name, opts = {}) {
  const pt = Number(opts.pt) || 10.2;
  const margin = Number(opts.margin) || 0.55;
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = String(text).split("\n");
  const body = [];
  let inList = false;
  let section = "";
  let headDone = false;
  const closeList = () => {
    if (inList) {
      body.push("</ul>");
      inList = false;
    }
  };

  // The lines above the first heading: the name, a headline, the contact line.
  const firstHeading = lines.findIndex((l) => /^[A-Z][A-Z &]{2,}$/.test(l.trim()));
  const head = (firstHeading > 0 ? lines.slice(0, firstHeading) : lines.slice(0, 3)).map((l) => l.trim()).filter(Boolean);
  const rest = firstHeading > 0 ? lines.slice(firstHeading) : lines.slice(3);
  if (head.length) {
    body.push(`<header><h1>${esc(head[0])}</h1>`);
    for (const h of head.slice(1)) {
      if (/@|\|\s|\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/.test(h)) {
        body.push(`<p class="contact">${h.split(/\s*\|\s*/).filter(Boolean).map(esc).join('<span class="dot"> &middot; </span>')}</p>`);
      } else {
        body.push(`<p class="headline">${esc(h)}</p>`);
      }
    }
    body.push("</header>");
    headDone = true;
  }

  for (const raw of rest) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    // SUMMARY, SKILLS, EXPERIENCE, EDUCATION
    if (/^[A-Z][A-Z &]{2,}$/.test(line)) {
      closeList();
      section = line;
      body.push(`<h2>${esc(line)}</h2>`);
      continue;
    }
    if (/^[-•*–·▪◦‣]\s+/.test(line)) {
      if (!inList) {
        body.push("<ul>");
        inList = true;
      }
      body.push(`<li>${esc(line.replace(/^[-•*–·▪◦‣]\s+/, ""))}</li>`);
      continue;
    }
    closeList();
    // "Company - Title (Jan 2019 - Present)": the title leads, the employer
    // follows, and the dates sit at the right edge of the same line.
    const role = line.match(/^(.*?)\s*\(([^()]*\d{4}[^()]*)\)\s*$/);
    if (role) {
      const parts = role[1].split(/\s+[-–—]\s+/);
      const isJob = /EXPERIENCE|EMPLOYMENT|WORK/.test(section);
      const lead = isJob && parts.length > 1 ? parts.slice(1).join(" - ") : parts[0];
      const follow = isJob && parts.length > 1 ? parts[0] : parts.slice(1).join(" - ");
      body.push(
        `<div class="role"><span class="what"><b>${esc(lead)}</b>${follow ? `<span class="at">, ${esc(follow)}</span>` : ""}</span>` +
          `<span class="when">${esc(role[2])}</span></div>`,
      );
      continue;
    }
    // "Sales: CRM, forecasting, …" in the skills section.
    const skill = /SKILL|COMPETENC|TOOLS/.test(section) ? line.match(/^([^:]{2,40}):\s*(.+)$/) : null;
    if (skill) {
      body.push(`<p class="skill"><b>${esc(skill[1])}:</b> ${esc(skill[2])}</p>`);
      continue;
    }
    body.push(`<p>${esc(line)}</p>`);
  }
  closeList();
  if (!headDone) body.unshift(`<header><h1>${esc(name)}</h1></header>`);

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)}</title>
<style>
  @page { size: Letter; margin: ${margin}in; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif;
         font-size: ${pt}pt; line-height: 1.33; color: #1b1f24; }
  #sheet { width: ${8.5 - 2 * margin}in; }
  header { border-bottom: 1.6pt solid #1f3a5f; padding-bottom: ${(pt * 0.5).toFixed(1)}pt; margin-bottom: ${(pt * 0.2).toFixed(1)}pt; }
  h1 { font-size: ${(pt * 2.15).toFixed(1)}pt; line-height: 1.1; margin: 0; color: #1f3a5f; letter-spacing: .2pt; font-weight: 700; }
  p.headline { margin: ${(pt * 0.2).toFixed(1)}pt 0 0; font-size: ${(pt * 1.08).toFixed(1)}pt; color: #3d4a59; font-weight: 600; }
  p.contact { margin: ${(pt * 0.25).toFixed(1)}pt 0 0; font-size: ${(pt * 0.93).toFixed(1)}pt; color: #4a5562; }
  .dot { color: #9aa5b1; }
  h2 { font-size: ${(pt * 0.95).toFixed(1)}pt; text-transform: uppercase; letter-spacing: 0; color: #1f3a5f;
       margin: ${(pt * 0.95).toFixed(1)}pt 0 ${(pt * 0.35).toFixed(1)}pt; padding-bottom: 1.5pt; border-bottom: .6pt solid #c5ccd4; font-weight: 700; }
  p { margin: 0 0 ${(pt * 0.3).toFixed(1)}pt; }
  p.skill { margin-bottom: ${(pt * 0.15).toFixed(1)}pt; }
  .role { display: flex; justify-content: space-between; align-items: baseline; gap: 10pt;
          margin: ${(pt * 0.6).toFixed(1)}pt 0 ${(pt * 0.15).toFixed(1)}pt; break-after: avoid; }
  .role:first-of-type { margin-top: 0; }
  .role .at { color: #3d4a59; }
  .role .when { white-space: nowrap; color: #4a5562; font-size: ${(pt * 0.93).toFixed(1)}pt; }
  ul { margin: 0 0 ${(pt * 0.25).toFixed(1)}pt ${(pt * 1.25).toFixed(1)}pt; padding: 0; }
  li { margin-bottom: ${(pt * 0.14).toFixed(1)}pt; padding-left: 1pt; }
  li::marker { color: #1f3a5f; }
</style></head><body><div id="sheet">${body.join("\n")}</div></body></html>`;
}

/**
 * A little shorter: one bullet fewer, from the last group that can spare one.
 *
 * Bullets are grouped under whatever line comes before them, in any section
 * and with any bullet mark, because the resume on file is in the owner's own
 * layout and not the one the panel writes. If there are no bullets left to
 * take, the longest paragraph in the lower half loses its last sentence.
 */
function trimResumeText(text) {
  const lines = String(text).split("\n");
  const isBullet = (t) => /^[-•*–·▪◦‣]\s+/.test(t);
  const groups = [];
  let cur = null;
  lines.forEach((l, i) => {
    const t = l.trim();
    if (isBullet(t)) {
      if (!cur) groups.push((cur = []));
      cur.push(i);
    } else if (t) {
      cur = null;
    }
  });
  for (const floor of [3, 2, 1]) {
    for (let g = groups.length - 1; g >= 0; g--) {
      if (groups[g].length > floor) {
        lines.splice(groups[g][groups[g].length - 1], 1);
        return lines.join("\n");
      }
    }
  }
  // No bullet to spare: shorten the longest paragraph below the top third.
  let longest = -1;
  for (let i = Math.floor(lines.length / 3); i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.length < 160 || /^[A-Z][A-Z &]{2,}$/.test(t)) continue;
    if (longest < 0 || t.length > lines[longest].trim().length) longest = i;
  }
  if (longest >= 0) {
    const parts = lines[longest].trim().split(/(?<=[.!?;])\s+/);
    if (parts.length > 1) {
      lines[longest] = parts.slice(0, -1).join(" ");
      return lines.join("\n");
    }
  }
  // Last of all, a whole bullet from the end, down to none.
  for (let g = groups.length - 1; g >= 0; g--) {
    if (groups[g].length > 0) {
      lines.splice(groups[g][groups[g].length - 1], 1);
      return lines.join("\n");
    }
  }
  return null;
}

/**
 * Print the resume as exactly one page.
 *
 * The largest size at which everything fits is used, so a short resume is
 * not left floating in the top half and a long one is not pushed onto a
 * second sheet. If it will not fit even at the smallest readable size, the
 * least recent roles give up a bullet at a time until it does — nothing is
 * cut from the summary, the skills or the most recent role first.
 *
 * Returns the PDF as a buffer (and writes it to `path` when one is given).
 */
const PRINTED = new Map();
async function renderResumePdf(page, text, name, path) {
  const margin = 0.5;
  const room = (11 - 2 * margin) * 96 * 0.985; // CSS px of printable height, less a hair
  const fits = async (t, pt) => {
    await page.setContent(resumeHtml(t, name, { pt, margin }), { waitUntil: "load" });
    const h = await page.evaluate(() => document.getElementById("sheet")?.getBoundingClientRect().height ?? 0);
    return h > 0 && h <= room;
  };
  let body = String(text);
  let used = null;
  let trimmed = 0;
  for (let round = 0; round < 90 && !used; round++) {
    for (const pt of round === 0 ? [11, 10.6, 10.2, 9.8, 9.4, 9.0, 8.7, 8.4] : [8.4]) {
      if (await fits(body, pt)) {
        used = pt;
        break;
      }
    }
    if (used) break;
    const shorter = trimResumeText(body);
    if (!shorter) break;
    body = shorter;
    trimmed++;
  }
  if (!used) await page.setContent(resumeHtml(body, name, { pt: 8.4, margin }), { waitUntil: "load" });
  const pdf = await page.pdf({ format: "Letter", printBackground: true, ...(path ? { path } : {}) });
  // What was in fact printed (older bullets may have been left off to fit), for the read-back (resumeverify.mjs).
  if (path) { PRINTED.set(path, body); if (PRINTED.size > 50) PRINTED.delete(PRINTED.keys().next().value); }
  const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  console.log(`    resume: ${pages || "?"} page(s) at ${used ?? 8.4}pt${trimmed ? `, ${trimmed} bullet(s) left off the older roles to fit` : ""}`);
  return pdf;
}

/**
 * Print the resume to a PDF and return its path.
 *
 * The filename is what a recruiter sees in the attachment list, so it carries
 * the candidate's name rather than a row id.
 */
async function buildResumePdf(context, text, profile, jobId) {
  const name = (profile.full_name || "Resume").trim();
  const safe = name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Resume";
  const path = `/tmp/${safe}_Resume_${jobId}.pdf`;

  const sheet = await context.newPage();
  try {
    await renderResumePdf(sheet, text, name, path);
    return path;
  } catch {
    return null;
  } finally {
    await sheet.close().catch(() => {});
  }
}


// ---------------------------------------------------------------------------
// Registering on an employer portal
// ---------------------------------------------------------------------------
//
// Workday will not show a form until you have an account, and it scopes that
// account to its tenant — so applying to five Target jobs needs one Target
// account, not five. The applier used to stop at the first password field and
// park the job, which ruled out most large employers.
//
// Each site gets its OWN generated password. Reusing the panel's password is
// the one shortcut not to take: the panel holds the resume, the contact
// details and the inbox, employer systems get breached routinely, and one
// leak would hand over all of it. A generated password costs nothing and
// limits a breach to the single employer the resume went to anyway.

/** A password that satisfies the usual portal rules without a human reading it. */
/**
 * The password for a new portal account, or for one being reset.
 *
 * The owner asked for one password everywhere — the panel's own — so that
 * any portal can be signed in to by hand without looking anything up. That
 * is their decision about their own accounts, taken knowing the cost: a
 * portal that leaks it leaks the panel's. It is used wherever it satisfies
 * the usual rules; a portal that needs something it lacks gets a generated
 * one, saved in the panel as before. Never logged.
 */
let EMPLOYMENT_WANT = { types: null, unknown: true };

function portalPassword(rules = {}) {
  const own = String(AP_PASSWORD ?? "");
  // Sixteen at least: a Workday portal refused a shorter one in its own
  // words, "password must include a minimum of 16 characters", twice a
  // round for three rounds. One made here is twenty, unless the portal
  // says how long it may be (SuccessFactors: 18 at most).
  const max = rules.max ?? 64;
  const symbols = rules.symbols ?? null;
  const fits = passwordFits(own, max, symbols);
  const made = fits ? own : generatePassword(max >= 20 ? 20 : Math.max(16, max - 2), symbols ?? undefined);
  // Never printed, whatever prints: the nets are told its value.
  secret(made);
  return made;
}

function generatePassword(length = 20, symbol = "!@#$%^&*") {
  const made = makePassword(length, symbol);
  secret(made);
  return made;
}

/** Is this a registration form rather than a sign-in one? */
async function looksLikeSignup(frame) {
  const passwords = await frame.$$('input[type=password]').catch(() => []);
  // Password plus confirm-password is the clearest signal there is.
  if (passwords.length >= 2) return true;

  const text = ((await frame.innerText("body").catch(() => "")) || "").toLowerCase();
  if (/create account|create an account|sign up|register|new to .{0,30}\?/.test(text)) {
    if (!/already have an account\s*\?\s*sign in\s*$/.test(text)) return true;
  }
  return false;
}

/**
 * Create or reuse an account on the portal the page is currently showing.
 *
 * Returns a status the caller can act on. Never invents a verification code:
 * when a portal insists on one, the job is parked with that reason rather
 * than left looking like a broken form.
 */
// Portals whose sign-in refused this run. Five Kohl's jobs each tried to
// register at the same wall, one after another, and five failed attempts at
// one tenant in six minutes is how an address gets locked out.
const WALLED_HOSTS = new Set();

/**
 * An account on a SuccessFactors portal.
 *
 * SAP serves every employer from the same few addresses — Colgate and a
 * hundred others are all "career4.successfactors.com" — and tells them apart
 * by the company named in the address. So the account is kept under the
 * address AND the company; kept under the address alone, the second employer
 * would be signed in to with the first one's password.
 *
 * Two screens, both read off real portals:
 *   sign in    #username, #password, "Sign In", and a link "Create an account"
 *   register   #fbclc_userName and #fbclc_emailConf (the email, twice),
 *              #fbclc_pwd and #fbclc_pwdConf, #fbclc_fName, #fbclc_lName,
 *              a country, a phone number, a privacy statement that has to be
 *              opened and accepted, then "Create Account".
 *
 * The notification boxes on the registration form are left as they are:
 * they offer job alerts and the like, which nobody asked for.
 */
async function successFactorsAccount(page, profile, job) {
  let company = "";
  let hostname = "";
  try {
    const u = new URL(page.url());
    hostname = u.hostname.toLowerCase();
    company = String(u.searchParams.get("company") ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
  } catch {
    return { ok: false, reason: "no host" };
  }
  const key = company ? `${hostname}/${company}` : hostname;
  if (WALLED_HOSTS.has(key)) {
    return { ok: false, reason: "this portal's sign-in already refused an earlier job in this run; not trying it again" };
  }
  const rows = (await db(`site_accounts?host=eq.${encodeURIComponent(key)}&select=*`)) ?? [];
  const existing = rows.find((r) => r.status !== "failed");
  const email = profile.email;
  // SuccessFactors refuses a password over 18 characters, in its own words
  // ("Password must not be longer than 18 characters"), and some portals
  // refuse symbols beyond a few ("require a valid input: Password"): seen on
  // 9 registrations in the rounds of 28 Nov. Sixteen, and only !@#$.
  const SF_RULES = { max: 18, symbols: "!@#$" };
  // A saved one is kept unless it is longer than SuccessFactors ever takes:
  // such a one never made an account.
  const password = existing?.password && String(existing.password).length <= SF_RULES.max ? existing.password : portalPassword(SF_RULES);
  const startedAt = page.url();
  await dismissBanners(page).catch(() => {});

  const shown = async (sel) => {
    for (const f of page.frames()) {
      for (const c of await f.$$(sel).catch(() => [])) {
        if (await c.isVisible().catch(() => false)) return c;
      }
    }
    return null;
  };
  const pressNamed = async (re, sel = "a, button, input[type=submit], input[type=button], [role=button]") => {
    for (const f of page.frames()) {
      for (const c of await f.$$(sel).catch(() => [])) {
        if (!(await c.isVisible().catch(() => false))) continue;
        const t = plainWords(((await c.innerText().catch(() => "")) || (await c.getAttribute("value").catch(() => "")) || (await c.getAttribute("aria-label").catch(() => "")) || ""));
        if (!re.test(t)) continue;
        await c.click({ timeout: 5000 }).catch(() => c.evaluate((n) => n.click()).catch(() => {}));
        return true;
      }
    }
    return false;
  };
  const put = async (sel, value) => {
    const box = await shown(sel);
    if (!box || value === undefined || value === null || value === "") return false;
    await box.fill(String(value), { timeout: 5000 }).catch(() => {});
    return true;
  };
  const choose = async (sel, re) => {
    const box = await shown(sel);
    if (!box) return false;
    const value = await box
      .evaluate((n, src) => {
        const want = new RegExp(src, "i");
        const o = Array.from(n.options ?? []).find((x) => want.test((x.textContent || "").trim()));
        return o ? o.value : null;
      }, re.source)
      .catch(() => null);
    if (value === null) return false;
    await box.selectOption(value, { timeout: 4000 }).catch(() => {});
    return true;
  };
  // Where the page is now, by which of the two forms is on it.
  const where = async () => ((await shown("#fbclc_userName")) ? "register" : (await shown("#username")) ? "signin" : "other");

  const signIn = async () => {
    await put("#username", email);
    await put("#password", password);
    if (!(await pressNamed(/^(sign in|log in)$/i, "button, input[type=submit], input[type=button]"))) return "no Sign In button on the page";
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    // Up to twenty seconds for the form to go away, or to say why it stays.
    // Four and a half were not enough: a sign-in that had worked was read as
    // refused while the portal was still answering.
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(1000);
      if ((await where()) !== "signin") return null;
      if (i >= 3 && (await refusal())) break;
    }
    return "the portal did not accept the saved sign-in";
  };
  // The portal's own words that a sign-in was refused, if it is showing any.
  const refusal = async () => {
    for (const f of page.frames()) {
      const said = await f
        .evaluate(() => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          return Array.from(document.querySelectorAll('[class*="error" i], [role=alert], .feedback, [id*="error" i]'))
            .filter(vis)
            .map((e) => (e.innerText || "").replace(/\s+/g, " ").trim())
            .find((t) => /invalid|incorrect|not (valid|recogni[sz]ed|match)|locked|try again|wrong/i.test(t)) ?? null;
        })
        .catch(() => null);
      if (said) return said;
    }
    return null;
  };
  // Signed in, by what only a signed-in page carries.
  const signedIn = async () => {
    for (const f of page.frames()) {
      for (const c of await f.$$("a, button").catch(() => [])) {
        if (!(await c.isVisible().catch(() => false))) continue;
        const t = plainWords(((await c.innerText().catch(() => "")) || (await c.getAttribute("aria-label").catch(() => "")) || ""));
        if (/^(sign out|log ?out|logout)$/i.test(t)) return true;
      }
    }
    return false;
  };

  // A passcode emailed to prove the address, asked for before the account
  // counts as made. Null when none is asked for or it was taken; otherwise
  // what went wrong.
  const PASSCODE = "#passcode, input[name='passcode']";
  const passcode = async () => {
    const box = await shown(PASSCODE);
    if (!box) return null;
    console.log("    successfactors: the portal emailed a passcode; reading it from the inbox");
    const code = await waitForVerificationCode(hostname, job.company, 10, 10_000, Date.now() - 90_000);
    if (!code) return "the emailed passcode did not arrive in time";
    await box.fill(String(code), { timeout: 5000 }).catch(() => {});
    if (!(await pressNamed(/^(continue|verify|submit|next|confirm)$/i, "button, input[type=submit], input[type=button]"))) {
      await box.press("Enter").catch(() => {});
    }
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    await page.waitForTimeout(5000);
    const still = await shown(PASSCODE);
    console.log(`    successfactors: passcode entered — ${still ? "the portal is still asking for it" : "taken"}`);
    return still ? "the portal did not take the emailed passcode" : null;
  };

  let at = await where();
  // An account known to be unconfirmed is not signed in to at all: the
  // sign-in is refused, and after a refusal neither the page's own link nor
  // the sign-in address will open the registration form. It is registered
  // afresh from the untouched sign-in page, which is the one route that has
  // been seen to work.
  const pending = existing?.status === "pending_verification";
  if (pending) console.log("    successfactors: the saved account was never confirmed; registering afresh");
  if (existing && !pending) {
    if (at === "register") {
      await pressNamed(/^(please sign in|sign in|already (a user|registered|have an account).*)$/i);
      await page.waitForTimeout(2500);
      at = await where();
    }
    if (at !== "signin") return { ok: false, reason: "the SuccessFactors sign-in page was not where it was expected" };
    const why = await signIn();
    if (!why) {
      const pc = await passcode();
      if (pc) return { ok: false, reason: "email_verification" };
      await saveAccount(key, email, password, "active", job.id, "signed in on SuccessFactors");
      console.log("    successfactors: signed in with the saved account");
      used("portal sign-in kept from before, used again");
      return { ok: true };
    }
    // An account that was registered but never confirmed by its passcode
    // does not exist as far as the portal is concerned: register again.
    const unconfirmed = existing.status === "pending_verification" || /^registered on successfactors/i.test(String(existing.note ?? ""));
    if (!unconfirmed) {
      WALLED_HOSTS.add(key);
      return { ok: false, reason: why };
    }
    // Marked for what it is, so the next attempt — the next posting in this
    // run, or this one half an hour on — registers instead of signing in.
    await saveAccount(key, email, password, "pending_verification", job.id, "SuccessFactors: the saved sign-in was refused; the account was never confirmed");
    console.log("    successfactors: the saved account was never confirmed; it will be registered afresh on the next attempt");
    return { ok: false, reason: "email_verification" };
  }

  if (at === "signin") {
    if (!(await pressNamed(/^(create an account|create account|not a registered user.*|new user.*)$/i))) {
      return { ok: false, reason: "no Create an account link on the SuccessFactors sign-in page" };
    }
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    for (let i = 0; i < 20 && (await where()) !== "register"; i++) await page.waitForTimeout(500);
    at = await where();
  }
  if (at !== "register") {
    // What is there instead, by shape: headings, the boxes on show, the
    // buttons. Never what is typed in them.
    const seen = await page
      .evaluate(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        return {
          heads: Array.from(document.querySelectorAll("h1, h2, h3")).filter(vis).map((h) => (h.innerText || "").replace(/\s+/g, " ").trim().slice(0, 44)).filter(Boolean).slice(0, 5),
          boxes: Array.from(document.querySelectorAll("input, select")).filter((e) => e.type !== "hidden" && vis(e)).map((e) => `${e.type || e.tagName.toLowerCase()}:${String(e.id || e.getAttribute("name") || "").replace(/\d{4,}/g, "N").slice(0, 22)}`).slice(0, 10),
          says: Array.from(document.querySelectorAll('[class*="error" i], [role=alert], .feedback')).filter(vis).map((e) => (e.innerText || "").replace(/\s+/g, " ").trim().slice(0, 90)).filter(Boolean).slice(0, 3),
          // The short links at the top of the page: "Sign In" or "Sign
          // Out" among them says which side of the door this is.
          links: Array.from(document.querySelectorAll("a, button")).filter(vis).map((e) => (e.innerText || "").replace(/\s+/g, " ").trim()).filter((t) => t && t.length < 22 && /sign|log|account|profile|welcome|application/i.test(t)).slice(0, 8),
        };
      })
      .catch(() => null);
    console.log(`    successfactors: the registration form did not open; the page shows ${JSON.stringify(seen).split(String(email)).join("[email]").slice(0, 600)}`);
    return { ok: false, reason: "the SuccessFactors registration form did not open" };
  }

  const filled = {
    email: await put("#fbclc_userName", email),
    again: await put("#fbclc_emailConf", email),
    password: await put("#fbclc_pwd", password),
    confirm: await put("#fbclc_pwdConf", password),
    first: await put("#fbclc_fName", profile.first_name),
    last: await put("#fbclc_lName", profile.last_name),
    country: await choose("#fbclc_country", /^united states( of america)?$/),
    code: await choose("#fbclc_ituCode", /united states|\(\+?1\)|^\+?1\b/),
    phone: await put("#fbclc_phoneNumber", String(profile.phone ?? "").replace(/^\+?1(?=\d{10}$)/, "").replace(/[^0-9]/g, "")),
    // "Make My Profile Visible to" is required on some portals and was left
    // empty (seen twice on 28 Nov). Its most private option: who may see a
    // profile is the person's to widen, never ours.
    visibility: await (async () => {
      for (const f of page.frames()) {
        const got = await f
          .evaluate(() => {
            const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const labelOf = (e) => ((e.id && document.querySelector(`label[for="${e.id}"]`)?.innerText) || e.getAttribute("aria-label") || e.closest("div,td,li")?.innerText || "").replace(/\s+/g, " ");
            for (const sel of Array.from(document.querySelectorAll("select")).filter(vis)) {
              if (!/visible to|visibility/i.test(labelOf(sel)) || String(sel.value ?? "").trim()) continue;
              const opts = Array.from(sel.options).filter((o) => o.value && !/^(select|choose|--|please)/i.test(o.text.trim()));
              const pick = opts.find((o) => /not visible|private|only me|nobody|no one|none|hidden/i.test(o.text)) ?? opts.find((o) => /internal|recruiter/i.test(o.text)) ?? opts[0];
              if (!pick) return "no option";
              sel.value = pick.value;
              sel.dispatchEvent(new Event("change", { bubbles: true }));
              return /not visible|private|only me|nobody|no one|none|hidden/i.test(pick.text) ? "the most private option" : /internal|recruiter/i.test(pick.text) ? "recruiters only" : "the only option offered";
            }
            return null;
          })
          .catch(() => null);
        if (got) return got;
      }
      return "not asked";
    })(),
  };

  // The privacy statement is behind a link and has to be opened and accepted
  // before the form will go.
  let privacy = "none seen";
  // Only the form's own link, by its own wording. A footer's "Privacy
  // Policy" is a different page, and following it leaves the form behind.
  // Colgate's is called "Terms of Use" and says so only when the form is
  // refused: "Please open the Terms of Use". So every such link INSIDE the
  // registration form is opened and accepted, by position rather than by a
  // list of names — the form's own links, never the page's footer.
  const formLinks = await (await shown("#fbclc_userName"))
    .evaluateHandle((n) => {
      let box = n.parentElement;
      for (let k = 0; box && k < 12; k++, box = box.parentElement) {
        if (box.tagName === "FORM" || (box.querySelector("#fbclc_pwd") && box.querySelector("#fbclc_lName"))) break;
      }
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      return Array.from((box ?? document.body).querySelectorAll("a, button"))
        .filter(vis)
        .filter((e) => /terms of use|privacy|data protection|consent statement|read and accept/i.test((e.innerText || "").replace(/\s+/g, " ")));
    })
    .catch(() => null);
  const links = formLinks ? await formLinks.getProperties().catch(() => new Map()) : new Map();
  let opened = 0;
  let accepted = 0;
  for (const h of links.values()) {
    const link = h.asElement();
    if (!link) continue;
    await link.click({ timeout: 4000 }).catch(() => link.evaluate((n) => n.click()).catch(() => {}));
    opened++;
    await page.waitForTimeout(1500);
    if (await pressNamed(/^(accept|i accept|agree|i agree|ok)$/i, "button, a, input[type=button]")) accepted++;
    await page.waitForTimeout(1200);
  }
  if (opened) privacy = `${accepted} of ${opened} statement(s) accepted`;
  else if (await pressNamed(/read and accept|accept the (data )?privacy|data privacy (statement|consent)/i, "a, button")) {
    await page.waitForTimeout(1500);
    privacy = (await pressNamed(/^(accept|i accept|agree|i agree)$/i, "button, a, input[type=button]")) ? "accepted" : "opened, no Accept found";
    await page.waitForTimeout(1200);
  }
  console.log(`    successfactors: registration form filled ${JSON.stringify(filled)}; privacy statement ${privacy}`);

  const created =
    (await (async () => {
      const own = await shown("#fbclc_createAccountButton");
      if (!own) return false;
      await own.click({ timeout: 5000 }).catch(() => own.evaluate((n) => n.click()).catch(() => {}));
      return true;
    })()) || (await pressNamed(/^(create account|create an account|register|sign up)$/i, "button, input[type=submit], input[type=button], a"));
  if (!created) {
    // Coty's portal has no separate registration: the account boxes are the
    // top of the application itself, and the one button at the bottom is
    // "Apply". There is nothing to create here; the application is filled
    // in below, on this same page, and the account comes into being when it
    // is sent. The password is kept now so that it is known then.
    for (const f of page.frames()) {
      for (const c of await f.$$("button, input[type=submit], input[type=button], a").catch(() => [])) {
        if (!(await c.isVisible().catch(() => false))) continue;
        const t = plainWords(((await c.innerText().catch(() => "")) || (await c.getAttribute("value").catch(() => "")) || ""));
        if (!/^(apply|apply now|submit|submit application)$/i.test(t)) continue;
        await saveAccount(key, email, password, "active", job.id, "SuccessFactors: the account is made by the application itself");
        console.log("    successfactors: this portal registers and applies on one page; carrying on with the application");
        return { ok: true, created: true };
      }
    }
    return { ok: false, reason: "no Create Account button on the SuccessFactors registration form" };
  }
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  await page.waitForTimeout(6000);

  {
    const pc = await passcode();
    if (pc) {
      await saveAccount(key, email, password, "pending_verification", job.id, `SuccessFactors: ${pc}`);
      return { ok: false, reason: "email_verification" };
    }
  }

  if ((await where()) === "register") {
    // What the form objects to, in its own words and by which boxes it
    // marks. The email address is taken out before anything is printed.
    const said = [];
    for (const f of page.frames()) {
      const part = await f
        .evaluate(() => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          return {
            words: Array.from(document.querySelectorAll('[class*="error" i], [class*="invalid" i], [role=alert], .feedback, [id*="error" i]'))
              .filter(vis)
              .map((e) => (e.innerText || "").replace(/\s+/g, " ").trim().slice(0, 110))
              .filter(Boolean)
              .slice(0, 6),
            empty: Array.from(document.querySelectorAll("input, select"))
              .filter((e) => e.type !== "hidden" && vis(e) && !String(e.value ?? "").trim() && (e.required || e.getAttribute("aria-required") === "true"))
              .map((e) => String(e.id || e.getAttribute("name") || "?").replace(/\d{4,}/g, "N").slice(0, 24))
              .slice(0, 8),
          };
        })
        .catch(() => null);
      if (part && (part.words.length || part.empty.length)) said.push(part);
    }
    const text = JSON.stringify(said).split(String(email)).join("[email]").slice(0, 700);
    console.log(`    successfactors: the registration form is still up; it says ${text}`);
    if (/already (exists|registered|in use)|account with this|is already/i.test(text)) {
      await saveAccount(key, email, password, "failed", job.id, "an account already exists for this email on this SuccessFactors portal");
      WALLED_HOSTS.add(key);
      return { ok: false, reason: "account already exists" };
    }
    WALLED_HOSTS.add(key);
    return { ok: false, reason: "the SuccessFactors registration form did not go through" };
  }

  // Worded apart from the older "registered on SuccessFactors", which was
  // also written for accounts whose passcode was never entered.
  await saveAccount(key, email, password, "active", job.id, "SuccessFactors account made and confirmed");
  console.log("    successfactors: registered");
  return { ok: true, created: true };
}

/**
 * The first screen of an iCIMS application: one box for an email, a tick to
 * accept the privacy notice, and "Next". It is a step of the application,
 * not the application — two attempts were filed as "not an application
 * form" for stopping here without ever pressing Next. It is filled and sent.
 * Where the portal then asks for a human to prove themselves, that
 * application stops there and is the owner's; the next is tried on its own
 * merits.
 */
async function icimsDoor(page, profile) {
  for (let turn = 0; turn < 2; turn++) {
    let frame = null;
    let box = null;
    for (const f of page.frames()) {
      const b = await f.$('input[name="css_loginName"], input[id*="loginName" i], form[action*="login" i] input[type=email]').catch(() => null);
      if (b && (await b.isVisible().catch(() => false))) { frame = f; box = b; break; }
    }
    if (!box) return { passed: turn > 0 };
    // With a password box beside it, it is a sign-in, and the wall below
    // has its own way with those.
    const pw = await frame.$("input[type=password]").catch(() => null);
    if (pw && (await pw.isVisible().catch(() => false))) return { passed: turn > 0 };
    await box.fill(String(profile.email ?? ""), { timeout: 4000 }).catch(() => {});
    // Some portals ask for a phone number on the same screen.
    const phone = await frame.$('input[name*="phoneNumber" i], input[id*="phoneNumber" i]').catch(() => null);
    if (phone && (await phone.isVisible().catch(() => false)) && !(await phone.inputValue().catch(() => ""))) {
      await phone.fill(String(profile.phone ?? "").replace(/[^0-9]/g, "").slice(-10), { timeout: 3000 }).catch(() => {});
    }
    // The notice to accept is worded and named differently on each: it is
    // the tick box on this screen, whatever it is called.
    let ticked = 0;
    for (const tick of await frame.$$("input[type=checkbox]").catch(() => [])) {
      const shown = (await tick.isVisible().catch(() => false)) || (await tick.evaluate((n) => !!(n.closest("label") || (n.id && document.querySelector(`label[for="${CSS.escape(n.id)}"]`)))).catch(() => false));
      if (!shown) continue;
      await tick.check({ timeout: 2000 }).catch(() => tick.check({ force: true, timeout: 2000 }).catch(() => {}));
      if (await tick.isChecked().catch(() => false)) ticked++;
    }
    console.log(`    icims: the first step — email entered${phone ? ", phone entered" : ""}, ${ticked} notice(s) accepted`);
    const next =
      (await frame.$('input[type=submit], button[type=submit]').catch(() => null)) ??
      (await frame.$('button:has-text("Next"), button:has-text("Continue"), a:has-text("Next")').catch(() => null));
    if (!next) {
      console.log("    icims: the email step has no button to send it by");
      return { passed: false };
    }
    await Promise.all([
      page.waitForLoadState("domcontentloaded", { timeout: 15000 }).catch(() => {}),
      next.click({ timeout: 5000 }).catch(() => next.click({ force: true, timeout: 5000 }).catch(() => {})),
    ]);
    // Watched, not glanced at once: an invisible check's challenge is drawn
    // a few seconds after Next, and a look at 3.5 s missed it, leaving the
    // stop to be called an unseen check, its cause not shown (6 of 6 iCIMS
    // stops in the week to 30 Nov read that way).
    for (let waited = 0; waited < 10_000; waited += 500) {
      await page.waitForTimeout(500);
      if (waited >= 2500 && (await visibleCaptcha(page))) break;
      const box = await frame.$('input[name="css_loginName"], input[id*="loginName" i]').catch(() => null);
      if (waited >= 2500 && (!box || !(await box.isVisible().catch(() => false)))) break;
    }
    if (await visibleCaptcha(page)) {
      console.log("    icims: after the email step the portal asks for a human check; this application waits for the owner");
      return { stop: { status: "needs_help", help_reason: "captcha", note: `Entered the email on the portal's first step; it then asked for a human check (${(await captchaSeen(page).catch(() => null)) ?? "a check frame"}, seen). Open it to finish — the resume for this posting is ready.` } };
    }
    const still = await frame.$('input[name="css_loginName"], input[id*="loginName" i]').catch(() => null);
    if (!still || !(await still.isVisible().catch(() => false))) {
      console.log("    icims: the email step was accepted");
      return { passed: true };
    }
    const says = ((await frame.evaluate(() => (document.querySelector('[class*="error" i], [role=alert]')?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 80)).catch(() => "")) || "").length;
    console.log(`    icims: the email step is still up after Next (${says ? `it shows a message of ${says} letters` : "it says nothing"})`);
  }
  // Twice refused on a screen that carries a human check with nothing to
  // press: the portal judged the visit on its own and turned it down. That
  // is the portal's decision and is reported as one — not as a form this
  // program failed to find, which is how it read before.
  for (const f of page.frames()) {
    const silent = await f.$('textarea[name="h-captcha-response"], textarea[id^="h-captcha-response"], textarea[name="g-recaptcha-response"], input[name="cf-turnstile-response"]').catch(() => null);
    if (silent) {
      const kind = (await silent.getAttribute("name").catch(() => "")) || (await silent.getAttribute("id").catch(() => "")) || "";
      const vendor = /h-captcha/.test(kind) ? "hcaptcha" : /recaptcha/.test(kind) ? "recaptcha" : /turnstile/.test(kind) ? "turnstile" : "an unnamed";
      // What the page itself said when it refused the step: the evidence
      // that tells a check's refusal from a box left unticked or a defect.
      const said = ((await f.evaluate(() => (Array.from(document.querySelectorAll('[class*="error" i], [role=alert], [aria-live]')).map((e) => e.innerText || "").join(" ").replace(/\s+/g, " ").trim().slice(0, 140))).catch(() => "")) || "").trim();
      console.log("    icims: the email step carries a human check that runs unseen and it did not pass this visit; this application waits for the owner");
      return { stop: { status: "needs_help", help_reason: "captcha", note: `The portal's first step ran its own invisible human check (${vendor}, its answer field present, the email refused twice; the page said: ${said ? `"${said}"` : "nothing"}) and did not let the email through. Open it to finish — the resume for this posting is ready.` } };
    }
  }
  return { passed: false };
}

// Portals whose account form asked for security questions, this run.
const SECURITY_WALLS = new Set();

/** What a person is told when an account could not be made or used. */
export function signInWallNote(account) {
  if (account?.reason === "security_questions") return SECURITY_QUESTIONS_NOTE;
  return `Could not get past the sign-in wall: ${account?.reason}.`;
}

async function ensureAccount(page, profile, job) {
  const host = hostOf(page.url());
  if (!host) return { ok: false, reason: "no host" };
  // SAP's portals have their own two screens and their own way of telling
  // employers apart.
  if (/(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu))$/i.test(host)) return await successFactorsAccount(page, profile, job);
  // A portal whose account wants security questions wants them for every
  // posting on it: said as that, not as a refusal.
  if (SECURITY_WALLS.has(host)) return { ok: false, reason: "security_questions" };
  if (WALLED_HOSTS.has(host)) {
    return { ok: false, reason: "this portal's sign-in already refused an earlier job in this run; not trying it again" };
  }

  // A row marked failed is not an account. Treating it as one meant a portal
  // whose registration never completed could only ever be signed into, with a
  // password that belongs to nothing — forever, because the host is unique so
  // nothing would replace it.
  const rows = (await db(`site_accounts?host=eq.${encodeURIComponent(host)}&select=*`)) ?? [];
  const existing = rows.find((r) => r.status !== "failed");
  const email = profile.email;
  const password = existing?.password ?? portalPassword();

  // Again here: the sign-in screen is reached by navigation, so a banner that
  // was dismissed on the job page can be back on this one.
  await dismissBanners(page).catch(() => {});

  // Some tenants open on a CHOOSER, not a form.
  //
  // Nine applications reported "no Create Account button on the page" against
  // a screen whose buttons were Sign In, Sign in with Google and Sign in with
  // LinkedIn, and whose field count was zero. There is no form there to fill;
  // the email form is behind the plain "Sign In" button. Press it and look
  // again — and never press the Google or LinkedIn one, which hands the
  // account to a third party the user did not choose.
  const noFieldsYet = async () =>
    (await page.$$("input[type=password], input[type=email]").catch(() => [])).length === 0;

  if (await noFieldsYet()) {
    // "Sign in with email" is the button, and it matched none of the five
    // spellings this knew — not "sign in", not "use email", not "continue
    // with email". Three Workday tenants reported no Create Account button
    // while the way in was sitting on the page: the bare header "Sign In"
    // matched, revealed nothing, and there was no second candidate to try.
    //
    // So: anything that offers email, or a plain sign in, and NEVER a
    // third-party identity button. That guard is the point of doing this by
    // name at all — pressing "Sign in with Google" would hand the account to
    // a provider the user did not choose, and both sit on this same screen.
    const WANTS_EMAIL =
      /^(sign|log)\s*(in|up)?\s*(with\s+|using\s+)?e-?mail$|^(continue|proceed|use)\s+(with\s+|using\s+)?e-?mail$|^(sign in|log in|sign up)$|^e-?mail$/i;
    const THIRD_PARTY = /google|linkedin|apple|facebook|microsoft|github|okta|sso|single[- ]sign/i;
    // Found afresh each round, and the button that names email before the
    // bare "Sign In".
    //
    // The first version collected every button once and worked down the
    // list. The header's "Sign In" came first; pressing it re-rendered the
    // page, and the handle it was still holding for "Sign in with email" was
    // dead by the time it got there. Kohl's and Cushman & Wakefield stopped
    // at this wall with the way through printed in their own failure note.
    const EMAIL_FIRST = [/e-?mail/i, /./];
    let through = false;
    for (const prefer of EMAIL_FIRST) {
      if (through) break;
      for (let round = 0; round < 2 && !through; round++) {
        let target = null;
        let label = "";
        for (const el of (await page.$$("button, a, [role=button]").catch(() => [])).slice(0, 80)) {
          const t = ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
          if (!t || THIRD_PARTY.test(t) || !WANTS_EMAIL.test(t) || !prefer.test(t)) continue;
          if (!(await el.isVisible().catch(() => false))) continue;
          target = el;
          label = t;
          break;
        }
        if (!target) break;
        try {
          await target.click({ timeout: 3000 });
        } catch {
          await target.click({ timeout: 3000, force: true }).catch(() => target.evaluate((b) => b.click()).catch(() => {}));
        }
        await until(async () => ((await noFieldsYet()) ? null : true), 6000);
        if (!(await noFieldsYet())) {
          console.log(`    pressed "${label.slice(0, 20)}" on the chooser; the sign-in form is up now`);
          through = true;
        }
      }
    }
  }

  let frame = (await richestFrame(page)).frame;
  const signup = !existing && (await looksLikeSignup(frame));

  // BOTH panels are on the page at once.
  //
  // The run log settled an argument I had been having with myself for an
  // hour: "3 password field(s)", "emailFilled: [true,false]". Workday renders
  // Sign In AND Create Account together — one email box and one password box
  // for signing in, another email and two passwords for registering.
  //
  // So there was never a panel to switch to, and counting password boxes to
  // work out which one was showing was meaningless. Worse, filling "the
  // frame" scattered the values across both forms: the email into one, the
  // passwords into the other, the consent box in neither. Each form was
  // individually incomplete, which is exactly why no error ever appeared —
  // neither was ever submitted with enough to complain about.
  //
  // The fix is to stop treating the page as one form. Find the button for
  // the errand, take the form AROUND it, and fill only inside that.
  // To sign in, first get to the sign-in panel.
  //
  // The page opens on Create Account, and offers the other one as "Already
  // have an account? Sign In". The header carries a button reading exactly
  // "Sign In" as well, which is not it — and that is the one every text match
  // has been finding, so the run pressed the header while the registration
  // form sat filled underneath.
  //
  // The page's own wording is the way to tell them apart.
  if (existing) {
    const switcher = await frame
      .evaluateHandle(() => {
        const all = Array.from(document.querySelectorAll("a, button, [role=button]"));
        return (
          all.find((e) => {
            if (!/^sign[\s-]?in$/i.test((e.innerText || "").trim())) return false;
            const near = (
              e.closest("div, p, section, li")?.innerText ?? ""
            ).toLowerCase();
            return near.includes("already have an account");
          }) ?? null
        );
      })
      .catch(() => null);
    const el = switcher?.asElement();
    if (el) {
      await el.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(2500);
      frame = (await richestFrame(page)).frame;
    }
  }

  // The other way round: the page opens on Sign In, and the way to make an
  // account is a line beneath it — "Don't have an account yet?". A portal
  // stopped there on 28 Nov with that line among what it offered. Pressed
  // only when no button on the page already says Create Account, and never
  // a third party's sign-in.
  if (!existing) {
    const toRegister = await frame
      .evaluateHandle(() => {
        const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const all = Array.from(document.querySelectorAll("a, button, [role=button]")).filter(shown);
        const words = (e) => (e.innerText || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        const THIRD = /google|linkedin|apple|facebook|microsoft|github|okta|\bsso\b|single[- ]sign/i;
        if (all.some((e) => /^(create (an |my |your |new )?account|register( now)?|sign[\s-]?up)$/i.test(words(e)))) return null;
        return (
          all.find((e) => !THIRD.test(words(e)) && /^((don'?t|do not) have an account( yet)?\??|new (user|here|candidate)\??|create one|create an account here)$/i.test(words(e))) ??
          all.find((e) => {
            const t = words(e);
            if (!t || THIRD.test(t) || !/^(create|register|sign[\s-]?up|join)\b/i.test(t)) return false;
            const near = (e.closest("div, p, section, li")?.innerText ?? "").toLowerCase();
            return /(don'?t|do not) have an account|new (user|here|to )/.test(near);
          }) ??
          null
        );
      })
      .catch(() => null);
    const el = toRegister?.asElement();
    if (el) {
      console.log("    the page opened on Sign In; pressing its own way to make an account");
      await el.click({ timeout: 5000 }).catch(() => el.evaluate((n) => n.click()).catch(() => {}));
      await page.waitForTimeout(2500);
      // What came next on 28 Nov: no boxes at all, a privacy statement and
      // "Agree" - the employer's own notice, agreed to before its account
      // form, as SuccessFactors' and iCIMS' are. Agreed to here the same
      // way (never "Decline", never a third party's button), then the
      // account form is given time to draw itself.
      const boxesShown = async () => {
        for (const f of page.frames()) {
          for (const b of await f.$$("input[type=password], input[type=email]").catch(() => [])) if (await b.isVisible().catch(() => false)) return true;
        }
        return false;
      };
      for (let turn = 0; turn < 2 && !(await boxesShown()); turn++) {
        const said = ((await page.innerText("body").catch(() => "")) || "").toLowerCase();
        if (!/privacy|terms|consent|data protection|personal (data|information)/.test(said)) break;
        const agreed = await frame
          .evaluateHandle(() => {
            const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const words = (e) => (e.innerText || e.value || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
            const YES = /^(i )?(agree|accept)( and continue| & continue)?$|^(accept|agree) and proceed$/i;
            const NOT = /google|linkedin|apple|facebook|microsoft|decline|disagree/i;
            return Array.from(document.querySelectorAll("button, a, input[type=button], input[type=submit], [role=button]"))
              .filter(shown)
              .find((e) => YES.test(words(e)) && !NOT.test(words(e))) ?? null;
          })
          .catch(() => null);
        const yes = agreed?.asElement();
        if (!yes) break;
        console.log("    a privacy statement before the account form: agreed to, as on the portal's own page");
        await yes.click({ timeout: 5000 }).catch(() => yes.evaluate((n) => n.click()).catch(() => {}));
        await page.waitForLoadState("domcontentloaded").catch(() => {});
        await page.waitForTimeout(2000);
        frame = (await richestFrame(page)).frame;
      }
      // A form drawn by the page's own script, a beat after the page.
      for (let i = 0; i < 8 && !(await boxesShown()); i++) await page.waitForTimeout(1000);
      frame = (await richestFrame(page)).frame;
    }
  }

  // An account form (or a sign-in) that asks for security questions. Their
  // answers are what the person sets up for themselves, so nothing is typed
  // into them, nothing is guessed, and nothing else on this form is sent: the
  // posting is set out for the person with that reason. Seen on 28 Nov: an
  // account form of username, password, its confirmation and
  // "securityQuestion1Answer", reported then as "no Create Account button".
  {
    const asked = [];
    for (const f of page.frames()) {
      const got = await f
        .evaluate((src) => {
          const re = new RegExp(src, "i");
          const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const labelOf = (e) => ((e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.innerText) || e.closest("label")?.innerText || "").replace(/\s+/g, " ");
          return Array.from(document.querySelectorAll("input, select, textarea"))
            .filter((e) => e.type !== "hidden" && shown(e))
            .filter((e) => [e.getAttribute("name"), e.id, e.getAttribute("aria-label"), e.getAttribute("placeholder"), labelOf(e)].some((t) => re.test(String(t ?? ""))))
            .map((e) => (e.tagName === "SELECT" ? "select" : e.type || e.tagName.toLowerCase()));
        }, SECURITY_QUESTION_RE.source)
        .catch(() => []);
      asked.push(...got);
    }
    if (asked.length) {
      console.log(`    the account form asks for security questions (${asked.length} box(es): ${JSON.stringify(asked.slice(0, 6))}); their answers are the person's own, so nothing is typed or sent`);
      SECURITY_WALLS.add(host);
      return { ok: false, reason: "security_questions" };
    }
  }

  // Workday says "Create Account"; SuccessFactors "Create an account";
  // others "Register" or "Sign up".
  const wantText = existing
    ? /^(sign[\s-]?in|log[\s-]?in)$/i
    : /^(create (an |my |your |new )?account|register( now)?|sign[\s-]?up|create (a |my )?profile)$/i;
  let action = null;
  for (const el of await frame.$$("button, input[type=submit]").catch(() => [])) {
    try {
      if (!(await el.isVisible().catch(() => false))) continue;
      if (!(await el.isEnabled().catch(() => false))) continue;
      const t = (
        (await el.innerText().catch(() => "")) ||
        (await el.getAttribute("value").catch(() => "")) ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (!wantText.test(t)) continue;
      // A button in the header is not a form's button, whatever it is called.
      // Requiring an ancestor that also holds a password field rules it out
      // by structure rather than by hoping "submit" is set.
      const inAForm = await el
        .evaluate((node) => {
          let n = node.parentElement;
          for (let i = 0; n && i < 12; i++) {
            if (n.querySelector("input[type=password]")) return true;
            n = n.parentElement;
          }
          return false;
        })
        .catch(() => false);
      if (!inAForm) continue;
      const type = await el.getAttribute("type").catch(() => null);
      if (!action || type === "submit") action = el;
      if (type === "submit") break;
    } catch {
      /* ignore */
    }
  }
  if (!action) {
    // What kind of wall this is, by shape: where it is, what its boxes are
    // called and what can be pressed. The portal's own page, nothing of the
    // owner's — and how the next portal's sign-in gets learned.
    try {
      const where = new URL(page.url());
      const shape = [];
      for (const f of page.frames()) {
        const part = await f
          .evaluate(() => {
            const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            return {
              boxes: Array.from(document.querySelectorAll("input, select"))
                .filter((e) => e.type !== "hidden" && shown(e))
                .slice(0, 14)
                .map((e) => `${String(e.id || e.getAttribute("name") || "?").replace(/\d{4,}/g, "N").slice(0, 26)}:${e.type || e.tagName.toLowerCase()}`),
              press: Array.from(document.querySelectorAll("button, a, input[type=submit], [role=button]"))
                .filter(shown)
                .map((e) => (e.innerText || e.value || "").replace(/\s+/g, " ").trim())
                .filter((t) => t && t.length < 40 && /sign|log|account|regist|creat|continue|next|apply|password|forgot|accept|agree/i.test(t))
                .slice(0, 14),
            };
          })
          .catch(() => null);
        if (part && (part.boxes.length || part.press.length)) shape.push(part);
      }
      console.log(`    the wall at ${where.hostname}${where.pathname.slice(0, 50)}: ${JSON.stringify(shape).slice(0, 900)}`);
    } catch {
      /* a description of the wall is a help, never a requirement */
    }
    return {
      ok: false,
      reason: existing
        ? "no Sign In button on the page"
        : "no Create Account button on the page (the page offered: " +
          (await page
            .$$eval("button, a, [role=button]", (els) =>
              els
                .map((e) => (e.innerText || "").replace(/\s+/g, " ").trim())
                .filter((t) => t && t.length < 28)
                .slice(0, 8)
                .join(", "),
            )
            .catch(() => "nothing readable")) +
          ")",
    };
  }

  // Everything below works inside this form, not the whole page.
  // Climb until the ancestor actually holds the fields this button submits.
  //
  // closest("form") is null here — Workday is a React app and does not use
  // form elements — so the first version fell back to the button's own
  // wrapper and then could not find an email field at all. The question is
  // not "what tag is this" but "what is the smallest thing containing this
  // button AND an email box AND a password box", and that can be asked
  // directly. With both panels on the page, the answer is the panel this
  // button belongs to.
  const scopeHandle = await action
    .evaluateHandle((el) => {
      const emailish = (i) =>
        i.offsetParent !== null &&
        ["text", "email", ""].includes(i.type) &&
        /e-?mail|username/i.test(
          `${i.getAttribute("aria-label") ?? ""} ${i.name ?? ""} ` +
            `${i.getAttribute("data-automation-id") ?? ""} ` +
            `${i.labels?.[0]?.innerText ?? ""} ${i.placeholder ?? ""}`,
        );
      let node = el.parentElement;
      for (let i = 0; node && i < 12; i++) {
        const inputs = Array.from(node.querySelectorAll("input"));
        if (inputs.some(emailish) && inputs.some((x) => x.type === "password")) return node;
        node = node.parentElement;
      }
      return null;
    })
    .catch(() => null);

  let scope = scopeHandle?.asElement() ?? frame;
  if (!scopeHandle?.asElement()) {
    console.log("    could not isolate the form around the button; filling the whole frame");
  }

  const fill = async (selector, value) => {
    const el = await scope.$(selector).catch(() => null);
    if (!el) return false;
    if (!(await el.isVisible().catch(() => false))) return false;
    await el.fill(String(value), { timeout: 5000 }).catch(() => {});
    return true;
  };

  // The email box, which has never once been filled.
  //
  // The selector below looked reasonable and matched nothing: Workday draws
  // its email field as a plain type="text" input identified by
  // data-automation-id, with no "mail" in the name or id. So every
  // registration was submitted with an empty email, and Workday refused it
  // without putting a word on the page — which is why four rounds of fixing
  // panels, buttons, banners and consent changed nothing.
  let emailDone = await fill(
    'input[type=email], input[name*="mail" i], input[id*="mail" i], ' +
      'input[data-automation-id*="mail" i], input[autocomplete="username"]',
    email,
  );

  // Still nothing: ask the labels instead of the attributes. readLabel is
  // what the form filler uses, and it reads this page correctly — the run log
  // has been printing "email address input-4" all day.
  if (!emailDone) {
    for (const el of await scope.$$("input").catch(() => [])) {
      try {
        const type = (await el.getAttribute("type")) || "text";
        if (!["text", "email", ""].includes(type)) continue;
        if (!(await el.isVisible().catch(() => false))) continue;
        const l = ((await el.evaluate(readLabel).catch(() => "")) || "").toLowerCase();
        if (!/e-?mail|username|user name/.test(l)) continue;
        await el.fill(String(email), { timeout: 5000 }).catch(() => {});
        emailDone = true;
        break;
      } catch {
        /* one unreadable field must not end the attempt */
      }
    }
  }
  if (!emailDone) {
    return { ok: false, reason: "could not find the email field on the sign-in screen" };
  }

  const passwordFields = await scope.$$("input[type=password]").catch(() => []);
  for (const field of passwordFields.slice(0, 2)) {
    await field.fill(password, { timeout: 5000 }).catch(() => {});
  }

  // Portals that ask twice sometimes label the second one "verify".
  await fill('input[name*="verify" i][type=password], input[id*="confirm" i][type=password]', password);

  // And sometimes the second box is not where the first one is.
  //
  // Kohl's and State Street show "Verify New Password", the log counted one
  // password box, and the registration was dropped without a word — while no
  // reset email came, so there was no existing account to blame. The form
  // was going in with its confirmation empty. Any box on the page that asks
  // for the password again and is still empty gets it.
  for (const box of await frame.$$("input").catch(() => [])) {
    try {
      if (!(await box.isVisible().catch(() => false))) continue;
      if (String(await box.inputValue().catch(() => "x"))) continue;
      const what = (
        ((await box.evaluate(readLabel).catch(() => "")) || "") + " " +
        ((await box.getAttribute("data-automation-id").catch(() => "")) || "") + " " +
        ((await box.getAttribute("name").catch(() => "")) || "") + " " +
        ((await box.getAttribute("id").catch(() => "")) || "")
      ).toLowerCase();
      if (!/verify|confirm|re-?enter|retype|repeat/.test(what) || !/password/.test(what)) continue;
      await box.fill(password, { timeout: 5000 }).catch(() => {});
      console.log("    registering: filled the password confirmation box, which sat outside the form");
    } catch {
      /* one unreadable box must not end the attempt */
    }
  }

  // The consent box, which nothing here has ever ticked.
  //
  // The registration screen listed it plainly — "candidate consent required"
  // — and Workday will not create an account without it. So the account was
  // never created, "Account created" was another unverified success, and the
  // password saved against this host belongs to no account at all. Signing in
  // with it later could not have worked whatever the button logic did.
  // Both the real thing and whatever a framework drew in its place — the same
  // lesson the email field just taught, applied before it costs another four
  // rounds.
  for (const box of await scope
    .$$('input[type=checkbox], [role=checkbox]')
    .catch(() => [])) {
    try {
      if (!(await box.isVisible().catch(() => false))) continue;
      if (await box.isChecked().catch(() => false)) continue;
      const boxLabel = (await box.evaluate(readLabel).catch(() => "")) || "";
      const required =
        (await box.getAttribute("required")) !== null ||
        (await box.getAttribute("aria-required")) === "true";
      // Required, or clearly a consent. Never anything else: ticking a random
      // box on a registration form is how you opt into marketing mail.
      if (!required && !/consent|agree|terms|privacy|acknowledge|accept/i.test(boxLabel)) continue;
      await box
        .check({ timeout: 3000 })
        .catch(() => box.click({ timeout: 3000 }).catch(() => {}));
    } catch {
      /* one unreadable box must not end the attempt */
    }
  }

  // The button was chosen before any of this, because the form around it is
  // what everything above was filled into.

  // Which button was actually pressed, and how many fields it had to work
  // with. "Registration did not complete" has been true three times without
  // ever saying what was attempted.
  {
    const t = ((await action.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
    // State, not contents. The repository is public, so what the fields HOLD
    // never goes in a log — only whether they hold anything.
    const state = await frame
      .evaluate(() => {
        const q = (s) => Array.from(document.querySelectorAll(s));
        return {
          // By label, not by attribute. The attribute version reported an
          // empty list while the field was being filled perfectly well by the
          // label path, which made this line actively misleading.
          emailFilled: q("input")
            .filter((e) => e.offsetParent !== null && ["text", "email", ""].includes(e.type))
            .filter((e) =>
              /e-?mail|username/i.test(
                `${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("name") ?? ""} ` +
                  `${e.getAttribute("data-automation-id") ?? ""} ` +
                  `${e.labels?.[0]?.innerText ?? ""} ${e.getAttribute("placeholder") ?? ""}`,
              ),
            )
            .map((e) => e.value.length > 0),
          passwordsFilled: q('input[type=password]')
            .filter((e) => e.offsetParent !== null)
            .map((e) => e.value.length > 0),
          checkboxes: q('input[type=checkbox]')
            .filter((e) => e.offsetParent !== null)
            .map((e) => ({ checked: e.checked, required: e.required })),
          // A custom control Workday draws itself would not be an <input>.
          ariaCheckboxes: q('[role=checkbox]').map((e) => e.getAttribute("aria-checked")),
          buttons: q("button")
            .filter((e) => e.offsetParent !== null)
            .slice(0, 6)
            .map((e) => ({
              text: (e.innerText || "").trim().slice(0, 24),
              disabled: e.disabled,
              ariaDisabled: e.getAttribute("aria-disabled"),
              type: e.getAttribute("type"),
            })),
        };
      })
      .catch(() => null);
    console.log(
      `    ${existing ? "signing in" : "registering"}: pressing "${t || "(unnamed)"}" ` +
        `with ${passwordFields.length} password field(s)`,
    );
    console.log(`    form state: ${JSON.stringify(state)}`);
  }

  // Say whether the click actually landed.
  //
  // This was `.catch(() => {})`, which is the fourth swallowed catch today to
  // hide the fault underneath it. Playwright refuses a click it cannot
  // deliver — an element covering the button, a target that moves, a
  // disabled control — and throws saying which. All of that was being thrown
  // away, leaving "the page did not change" as the only symptom of a button
  // that was never really pressed.
  // Three ways to press it, because the ordinary one does not work here.
  //
  // Playwright reported the button "visible, enabled and stable" and then hung
  // on "scrolling into view" until the timeout — so the click was never
  // delivered, on every tenant, all day. Workday's layout defeats the scroll
  // it does before clicking.
  //
  // So: scroll it in by hand first, then ask Playwright to click without
  // repeating that work, and if it still will not, dispatch the click on the
  // element itself. React listens for real click events at the document root,
  // so a dispatched one reaches its handler.
  const press = async () => {
    await action.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    const direct = await action
      .click({ timeout: 6000 })
      .then(() => null)
      .catch((e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 160));
    if (!direct) return null;

    const forced = await action
      .click({ timeout: 6000, force: true })
      .then(() => null)
      .catch((e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 160));
    if (!forced) {
      console.log("    pressed it the second way (force), the ordinary click would not land");
      return null;
    }

    const dispatched = await action
      .evaluate((el) => {
        el.click();
        return true;
      })
      .then(() => null)
      .catch((e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 160));
    if (!dispatched) {
      console.log("    pressed it the third way (dispatched), neither click would land");
      return null;
    }
    return `${direct} | forced: ${forced} | dispatched: ${dispatched}`;
  };

  const clickError = await press();
  if (clickError) {
    console.log(`    the click did not land: ${clickError}`);
    return { ok: false, reason: `could not press the button: ${clickError}` };
  }
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  await page.waitForTimeout(4000);

  // The "Create Account" that was pressed may have been the way TO the form.
  //
  // State Street, Capital Health and Kohl's open on Sign In — one email box,
  // one password box — with "Create Account" beneath it. That button passed
  // every test for being a form's own (it sits beside a password box), so the
  // sign-in form was filled and it was pressed: which did not register
  // anything, it opened the registration form. The log said so each time
  // without being heard — "pressing Create Account with 1 password field(s)",
  // then a page asking for "Verify New Password" — and the run reported that
  // the portal had dropped a complete registration.
  //
  // A registration form that has just appeared, with its password boxes
  // empty, is that form: fill it and press its own button.
  if (!existing && passwordFields.length < 2) {
    const fresh = (await richestFrame(page)).frame;
    const boxes = [];
    for (const b of await fresh.$$("input[type=password]").catch(() => [])) {
      if (await b.isVisible().catch(() => false)) boxes.push(b);
    }
    let empty = 0;
    for (const b of boxes) if (!String(await b.inputValue().catch(() => "x"))) empty++;
    if (!(boxes.length >= 2 && empty >= 1)) {
      // Why the registration form was not recognised, when it was not: every
      // box in every frame, by what it is and whether it shows and holds
      // anything. Never what it holds.
      const seen = [];
      for (const f of page.frames()) {
        const part = await f
          .evaluate(() =>
            Array.from(document.querySelectorAll("input"))
              .filter((e) => !["hidden", "checkbox", "radio", "file", "submit"].includes(e.type))
              .slice(0, 12)
              .map((e) => {
                const r = e.getBoundingClientRect();
                const name = String(e.getAttribute("data-automation-id") || e.getAttribute("name") || e.id || "?").replace(/\d{3,}/g, "N").slice(0, 22);
                return `${name}:${e.type}:${r.width > 0 && r.height > 0 ? "shown" : "hidden"}:${e.value ? "set" : "empty"}`;
              }),
          )
          .catch(() => []);
        if (part.length) seen.push(part);
      }
      console.log(`    registering: after the press, ${boxes.length} password box(es) show, ${empty} empty; boxes by frame ${JSON.stringify(seen).slice(0, 900)}`);
    }
    if (boxes.length >= 2 && empty >= 1) {
      console.log(`    registering: that button opened the registration form (${boxes.length} password boxes, ${empty} empty); filling it`);
      let emailBoxes = 0;
      for (const el of await fresh.$$("input").catch(() => [])) {
        try {
          const type = (await el.getAttribute("type")) || "text";
          if (!["text", "email", ""].includes(type)) continue;
          if (!(await el.isVisible().catch(() => false))) continue;
          const l = (
            ((await el.evaluate(readLabel).catch(() => "")) || "") + " " +
            ((await el.getAttribute("data-automation-id").catch(() => "")) || "") + " " +
            ((await el.getAttribute("name").catch(() => "")) || "") + " " +
            ((await el.getAttribute("autocomplete").catch(() => "")) || "")
          ).toLowerCase();
          if (!/e-?mail|username|user name/.test(l)) continue;
          await el.fill(String(email), { timeout: 5000 }).catch(() => {});
          emailBoxes++;
        } catch {
          /* one unreadable field must not end the attempt */
        }
      }
      for (const b of boxes) await b.fill(password, { timeout: 5000 }).catch(() => {});
      for (const box of await fresh.$$('input[type=checkbox], [role=checkbox]').catch(() => [])) {
        try {
          if (!(await box.isVisible().catch(() => false))) continue;
          if (await box.isChecked().catch(() => false)) continue;
          const boxLabel = (await box.evaluate(readLabel).catch(() => "")) || "";
          const required =
            (await box.getAttribute("required")) !== null ||
            (await box.getAttribute("aria-required")) === "true";
          // The same rule as above: required, or plainly a consent.
          if (!required && !/consent|agree|terms|privacy|acknowledge|accept/i.test(boxLabel)) continue;
          await box.check({ timeout: 3000 }).catch(() => box.click({ timeout: 3000 }).catch(() => {}));
        } catch {
          /* one unreadable box must not end the attempt */
        }
      }
      // This form's own button: "Create Account" with the password boxes
      // around it, a submit where there is one.
      let own = null;
      for (const el of await fresh.$$("button, input[type=submit]").catch(() => [])) {
        try {
          if (!(await el.isVisible().catch(() => false))) continue;
          if (!(await el.isEnabled().catch(() => false))) continue;
          const t = ((await el.innerText().catch(() => "")) || (await el.getAttribute("value").catch(() => "")) || "").replace(/\s+/g, " ").trim();
          if (!/^create account$/i.test(t)) continue;
          const beside = await el
            .evaluate((node) => {
              let n = node.parentElement;
              for (let i = 0; n && i < 12; i++) {
                if (n.querySelectorAll("input[type=password]").length >= 2) return true;
                n = n.parentElement;
              }
              return false;
            })
            .catch(() => false);
          if (!beside) continue;
          const type = await el.getAttribute("type").catch(() => null);
          if (!own || type === "submit") own = el;
          if (type === "submit") break;
        } catch {
          /* ignore */
        }
      }
      if (own) {
        action = own;
        scope = fresh;
        console.log(`    registering: pressing the registration form's own "Create Account" (email boxes filled: ${emailBoxes})`);
        const again = await press();
        if (again) console.log(`    the click did not land: ${again}`);
        await page.waitForLoadState("domcontentloaded").catch(() => {});
        await page.waitForTimeout(4000);

        // Capital Health and State Street: the form was filled, the button
        // was pressed the forceful way, and the page did not move and did not
        // complain — which is a press that never reached anything, not a
        // registration refused. Workday lays a cover over its buttons and
        // listens there; a forced click aimed at the button beneath can miss
        // both. So while the form is still up, press it the other ways a
        // person's click could arrive, one at a time, and stop at the first
        // that moves the page.
        const shownPasswords = async () => {
          const out = [];
          for (const b of await fresh.$$("input[type=password]").catch(() => [])) {
            if (await b.isVisible().catch(() => false)) out.push(b);
          }
          return out;
        };
        let up = await shownPasswords();
        if (up.length >= 2) {
          let refilled = 0;
          for (const b of up) {
            if (String(await b.inputValue().catch(() => "x"))) continue;
            await b.fill(password, { timeout: 5000 }).catch(() => {});
            refilled++;
          }
          if (refilled) console.log(`    registering: ${refilled} password box(es) had been emptied by the page; filled again`);
          const ways = [
            [
              "the cover Workday lays over the button",
              async () => {
                const cover = (await own.evaluateHandle((b) => b.parentElement?.querySelector('[data-automation-id="click_filter"]') ?? null)).asElement();
                if (!cover) return false;
                await cover.click({ timeout: 4000 });
                return true;
              },
            ],
            ["a click sent to the button itself", async () => { await own.evaluate((b) => b.click()); return true; }],
            ["Enter in the last password box", async () => { await up[up.length - 1].press("Enter", { timeout: 4000 }); return true; }],
          ];
          for (const [name, go] of ways) {
            if (!(await go().catch(() => false))) continue;
            await page.waitForLoadState("domcontentloaded").catch(() => {});
            await page.waitForTimeout(3500);
            up = await shownPasswords();
            console.log(`    registering: the form had not moved; tried ${name} — ${up.length >= 2 ? "still there" : "it moved"}`);
            if (up.length < 2) break;
          }
        }
      } else {
        console.log("    registering: the registration form has no Create Account button of its own that could be found");
      }
    }
  }

  let after = ((await page.innerText("body").catch(() => "")) || "").toLowerCase();

  // "Error: Please check the box to continue" — Comcast, in as many words.
  //
  // The checkbox pass ticks what is marked required or reads as consent, and
  // deliberately leaves anything else alone: ticking an unknown box on a
  // registration form is how someone gets signed up for marketing in their
  // own name. Comcast's box is neither marked required nor worded like
  // consent, so it stayed empty and the form refused.
  //
  // Asking the form first keeps both properties. Nothing is ticked blindly;
  // it is ticked because the page said, in response to a real attempt, that
  // a box is what it is waiting for.
  if (/check the box|must agree|accept the terms|please consent|required to continue/i.test(after)) {
    let ticked = 0;
    for (const box of await scope.$$('input[type=checkbox], [role=checkbox]').catch(() => [])) {
      try {
        if (!(await box.isVisible().catch(() => false))) continue;
        if (await box.isChecked().catch(() => false)) continue;
        await box.check({ timeout: 3000 }).catch(() => box.click({ timeout: 3000, force: true }).catch(() => {}));
        ticked++;
      } catch {
        /* one box must not end the attempt */
      }
    }
    if (ticked) {
      console.log(`    the form asked for a box to be ticked; ticked ${ticked} and tried again`);
      await press();
      await page.waitForLoadState("domcontentloaded").catch(() => {});
      await page.waitForTimeout(4000);
      after = ((await page.innerText("body").catch(() => "")) || "").toLowerCase();
    }
  }

  // Verification by email. No longer a hard stop: the inbox is wired up.
  //
  // Workday sends a LINK, not a code — "Click this link to confirm your email
  // address and complete setup for your candidate account", good for 24
  // hours. So the panel is asked for it, which reads the connected mailbox,
  // and the link is opened here.
  if (/verify your email|verification (code|email)|check your (email|inbox)|we sent you a|confirm your email/.test(after)) {
    const link = await waitForVerificationLink(host);
    if (link) {
      console.log("    opening the verification link from the inbox");
      await page.goto(link, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(4000);
      await dismissBanners(page).catch(() => {});
      if (signup) await saveAccount(host, email, password, "active", job.id, "verified by email link");
      return { ok: true, created: signup, verified: true };
    }

    if (signup) {
      await saveAccount(host, email, password, "pending_verification", job.id,
        "portal emailed a verification link; it had not arrived in time");
    }
    return { ok: false, reason: "email_verification" };
  }

  // An account that is already there is looked for first. Two Workday
  // sign-ups in one live round ended "password rejected by portal" on a
  // password that meets every rule: the page prints its password rules
  // ("Password must contain…") beside the box whether or not anything is
  // wrong, and that standing hint was read as a refusal — which also hid
  // the real reason, and kept the reset below from ever being tried.
  if (/already (exists|registered)|account with this email/.test(after)) {
    // Someone (or an earlier run) registered already and we lack the password.
    let asked = false;
    if (!RESET_TRIED.has(host) && (await resetNotRecent(host))) {
      RESET_TRIED.add(host);
      asked = true;
      const fresh = portalPassword();
      await page.goto(page.url(), { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(2500);
      if (await resetPassword(page, host, email, fresh)) {
        await saveAccount(host, email, fresh, "active", job.id, "password reset through the portal's own email link");
        return await signInAfterReset(page, profile, job);
      }
    }
    await saveAccount(host, email, password, "failed", job.id,
      `an account already exists for this email${asked ? "; password reset requested through the portal's own email link, and it did not go through" : ""}`);
    return { ok: false, reason: "account already exists" };
  }
  {
    // A refusal is what the page says in an error, not what it prints as advice.
    const errors = ((await page.$$eval(
      '[role=alert], [aria-live=assertive], [data-automation-id*="error" i], [class*="error" i], [id*="error" i]',
      (els) => els.filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; }).map((e) => e.innerText || "").join(" "),
    ).catch(() => "")) || "").toLowerCase();
    const inPage = (after.match(/.{0,60}(password (does not|doesn't) meet|invalid password).{0,60}/) ?? [])[0];
    if (inPage) console.log(`note: the page's own words about the password: ${JSON.stringify(inPage.replace(/\s+/g, " ").trim())}`);
    if (/password (does not|doesn't) meet|invalid password/.test(after) || /password (must|should|needs to|is too|cannot|can't)|passwords? (do not|don't) match/.test(errors)) {
      console.log(`note: the portal's own words about the password: ${JSON.stringify(errors.replace(/\s+/g, " ").trim().slice(0, 160))}`);
      return { ok: false, reason: "password rejected by portal" };
    }
  }

  // Did it actually get past the wall?
  //
  // Nothing above proves it did. The checks are all for KNOWN failures, so
  // anything unrecognised fell through to "ok" — and that is how twenty-five
  // AT&T postings each reported "signed in with the saved account", were
  // requeued, met the same login screen, and spent thirty-three minutes
  // doing it. It is the same mistake the submit path made this morning:
  // absence of a known error is not evidence of success.
  //
  // A password box still on screen is evidence of the opposite.
  const after2 = (await richestFrame(page)).frame;
  const stillThere = await after2.$("input[type=password]").catch(() => null);
  if (stillThere && (await stillThere.isVisible().catch(() => false))) {
    const texts = [];
    for (const el of (await after2.$$("a, button, [role=button]").catch(() => [])).slice(0, 40)) {
      const t = ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (t && texts.length < 14) texts.push(t.slice(0, 40));
    }
    // What is the form objecting to? Three attempts have now ended here with
    // nothing but a list of buttons, and a registration form that refuses a
    // submission almost always says why somewhere on the page.
    const complaints = [];
    for (const sel of [
      "[role=alert]",
      '[aria-invalid="true"]',
      '[class*="error" i]',
      '[data-automation-id*="error" i]',
      '[id*="error" i]',
    ]) {
      for (const el of (await after2.$$(sel).catch(() => [])).slice(0, 10)) {
        try {
          if (!(await el.isVisible().catch(() => false))) continue;
          const t = (
            (await el.innerText().catch(() => "")) ||
            (await el.getAttribute("aria-label").catch(() => "")) ||
            ""
          )
            .replace(/\s+/g, " ")
            .trim();
          if (t && t.length < 160 && !complaints.includes(t)) complaints.push(t);
        } catch {
          /* ignore */
        }
      }
    }
    // Registered, and Workday has moved on to its sign-in screen.
    //
    // The registration screen asks for "Verify New Password". The sign-in one
    // does not. A password box still being on screen was read as failure,
    // when for a registration that SUCCEEDED this is exactly what success
    // looks like: the account exists, and the portal now wants it signed
    // into. Two of the last four did this and were reported as failures.
    const bodyNow = ((await page.innerText("body").catch(() => "")) || "").toLowerCase();
    if (signup && !/verify new password/.test(bodyNow)) {
      console.log("    registered; the portal moved on to its sign-in screen");
      await saveAccount(host, email, password, "active", job.id,
        "registered, signing in on the next pass");
      return { ok: true, created: true };
    }

    console.log(`    still on the login screen; controls: ${JSON.stringify(texts)}`);
    console.log(`    page complaints: ${JSON.stringify(complaints.slice(0, 8))}`);

    // Nothing in the error elements, three times running. So read the page's
    // own words — the sentences that mention the things a registration form
    // refuses over — rather than inferring from its silence a seventh time.
    //
    // The address is redacted before anything is logged: this repository is
    // public and its run logs are public with it.
    const body = ((await page.innerText("body").catch(() => "")) || "")
      .split(String(email))
      .join("[email]");
    const lines = body
      .split(/\n+/)
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(
        (l) =>
          l.length > 8 &&
          l.length < 180 &&
          /password|email|address|required|must|invalid|already|unable|cannot|try again|sorry|error/i.test(
            l,
          ),
      );
    console.log(`    page says: ${JSON.stringify([...new Set(lines)].slice(0, 10))}`);
    // An account that exists and will not open: reset its password.
    //
    // Prudential has an account under this address whose password is not the
    // one on file, and every posting there ended at this screen. The portal
    // offers its own way out, and the inbox it writes to is connected.
    //
    // The same goes for a registration the portal drops without a word:
    // Kohl's, CarMax and Cushman & Wakefield each took a complete form —
    // address, both passwords, consent — and simply showed it again. A portal
    // that will not say "this address is already registered" behaves exactly
    // like that, and asking for a reset answers the question: the email only
    // comes if the account is there.
    if (
      !RESET_TRIED.has(host) &&
      (signup || existing || /wrong email|incorrect|invalid|locked|does not match/i.test(bodyNow)) &&
      (await resetNotRecent(host))
    ) {
      RESET_TRIED.add(host);
      const fresh = portalPassword();
      if (await resetPassword(page, host, email, fresh)) {
        await saveAccount(host, email, fresh, "active", job.id, "password reset through the portal's own email link");
        return await signInAfterReset(page, profile, job);
      }
    }

    // Mark it failed so the next run registers afresh instead of signing in
    // forever with a password that may belong to no account.
    if (existing) {
      await saveAccount(host, existing.email ?? email, existing.password ?? password, "failed",
        job.id, "signing in with this did not get past the login screen");
    }
    WALLED_HOSTS.add(host);
    return {
      ok: false,
      reason: signup
        ? "registration did not complete — the password screen is still showing"
        : "sign-in did not complete — the password screen is still showing",
    };
  }

  // Some tenants verify silently. They let the sign-in through, say nothing
  // on the page, and email an activation link anyway — Bristol Myers Squibb
  // did exactly that: the mail arrived while the applier was already filling
  // the form, the screen never asked for it, so nothing opened it and the
  // account stayed unverified. Look for a link whenever we have just got in,
  // not only when the screen tells us to.
  let verifiedNow = false;
  // Once per host per run. This was costing seventeen seconds on every
  // single job and finding nothing almost every time: a portal emails the
  // link when the account is made, not each time it is used.
  if (!/verified/i.test(String(existing?.note ?? "")) && !CHECKED_INBOX.has(host)) {
    CHECKED_INBOX.add(host);
    const quiet = await waitForVerificationLink(host, signup ? 3 : 1, 6000);
    if (quiet) verifiedNow = await openVerificationLink(page, quiet);
  }

  if (signup || verifiedNow) {
    await saveAccount(
      host,
      email,
      password,
      "active",
      job.id,
      verifiedNow ? "verified by email link" : null,
    );
  } else if (existing) {
    await db(`site_accounts?host=eq.${encodeURIComponent(host)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ last_used_at: new Date().toISOString() }),
    }).catch(() => {});
  }

  return { ok: true, created: signup, verified: verifiedNow };
}

const RESET_TRIED = new Set();

async function resetNotRecent(host) {
  const rows = (await db(`site_accounts?host=eq.${encodeURIComponent(host)}&select=note,last_used_at`).catch(() => [])) ?? [];
  return !rows[0] || !resetRecently(rows[0].note, rows[0].last_used_at);
}

/**
 * The portal's own "Forgot your password?" route, start to finish: ask for
 * the email, read the link from the connected inbox, set a new password.
 * True only when the portal has accepted the new password.
 */
async function resetPassword(page, host, email, fresh) {
  const startUrl = page.url();
  // The first element that is actually on screen, not merely first in the
  // markup: Workday keeps both panels' fields in the page at once.
  const firstShown = async (frame, selector, test) => {
    for (const el of (await frame.$$(selector).catch(() => [])).slice(0, 60)) {
      try {
        if (!(await el.isVisible().catch(() => false))) continue;
        if (test && !(await test(el))) continue;
        return el;
      } catch {
        /* keep looking */
      }
    }
    return null;
  };
  const textOf = async (el) =>
    (
      (await el.innerText().catch(() => "")) ||
      (await el.getAttribute("aria-label").catch(() => "")) ||
      (await el.getAttribute("value").catch(() => "")) ||
      ""
    )
      .replace(/\s+/g, " ")
      .trim();
  const pressIt = async (el) => {
    await el.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    await el
      .click({ timeout: 4000 })
      .catch(() => el.click({ force: true, timeout: 4000 }).catch(() => el.evaluate((n) => n.click()).catch(() => {})));
  };

  try {
    let frame = (await richestFrame(page)).frame;
    const findForgot = async () =>
      await firstShown(frame, "a, button, [role=button], [role=link]", async (el) =>
        /forgot.{0,12}password|reset.{0,6}password/i.test(await textOf(el)),
      );
    let forgot = await findForgot();
    if (!forgot) {
      // The link lives on the sign-in panel, and a registration that was
      // dropped leaves the page on the other one: "Already have an account?
      // Sign In" is the way across.
      const across = await frame
        .evaluateHandle(() => {
          const all = Array.from(document.querySelectorAll("a, button, [role=button], [role=link]"));
          return (
            all.find((e) => {
              if (!/^sign[\s-]?in$/i.test((e.innerText || "").trim())) return false;
              const near = (e.closest("div, p, section, li")?.innerText ?? "").toLowerCase();
              return near.includes("already have an account");
            }) ?? null
          );
        })
        .catch(() => null);
      const el = across?.asElement();
      if (el) {
        await pressIt(el);
        await page.waitForTimeout(2500);
        frame = (await richestFrame(page)).frame;
        forgot = await findForgot();
      }
    }
    if (!forgot) {
      console.log("    password reset: no forgot-password control on this screen");
      return false;
    }
    await pressIt(forgot);
    await page.waitForTimeout(2500);

    frame = (await richestFrame(page)).frame;
    const box = await firstShown(frame, "input", async (el) => {
      const type = ((await el.getAttribute("type").catch(() => "")) || "text").toLowerCase();
      if (!["text", "email"].includes(type)) return false;
      const l = (
        ((await el.evaluate(readLabel).catch(() => "")) || "") +
        " " +
        ((await el.getAttribute("data-automation-id").catch(() => "")) || "") +
        " " +
        ((await el.getAttribute("name").catch(() => "")) || "")
      ).toLowerCase();
      return /e-?mail|user ?name/.test(l);
    });
    if (!box) {
      console.log("    password reset: the forgot-password screen has no email box");
      return false;
    }
    await box.fill(String(email), { timeout: 4000 }).catch(() => {});
    const send = await firstShown(frame, "button, input[type=submit], [role=button]", async (el) =>
      /^(reset password|reset|send( reset)?( link| email)?|submit|continue|next)$/i.test(await textOf(el)),
    );
    if (send) await pressIt(send);
    else await box.press("Enter").catch(() => {});
    console.log(`    password reset: asked the portal for the email (${send ? "button" : "Enter"})`);
    await page.waitForTimeout(3000);

    const link = await waitForVerificationLink(host, 9, 9000, "reset");
    if (!link) {
      // No mail means no account under this address, or a portal that will
      // not say. Either way there is nothing to reset.
      console.log("    password reset: no reset email arrived");
      await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(2500);
      return false;
    }
    await page.goto(link, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(4500);
    await dismissBanners(page).catch(() => {});

    frame = (await richestFrame(page)).frame;
    const shownPasswords = async () => {
      const out = [];
      for (const b of await (await richestFrame(page)).frame.$$("input[type=password]").catch(() => [])) {
        if (await b.isVisible().catch(() => false)) out.push(b);
      }
      return out;
    };
    const boxes = await shownPasswords();
    if (!boxes.length) {
      // Structure and wording only; the address never goes in a public log.
      const says = ((await page.innerText("body").catch(() => "")) || "")
        .split(String(email)).join("[email]")
        .replace(/\s+/g, " ")
        .slice(0, 140);
      console.log(`    password reset: the reset link opened a page with no password box — it says: ${JSON.stringify(says)}`);
      return false;
    }
    // Some tenants ask for the address again on this screen.
    const again = await firstShown(frame, "input", async (el) => {
      const type = ((await el.getAttribute("type").catch(() => "")) || "text").toLowerCase();
      if (!["text", "email"].includes(type)) return false;
      if (String(await el.inputValue().catch(() => "x")).trim()) return false;
      const l = ((await el.evaluate(readLabel).catch(() => "")) || "").toLowerCase();
      return /e-?mail|user ?name/.test(l);
    });
    if (again) await again.fill(String(email), { timeout: 4000 }).catch(() => {});
    for (const b of boxes.slice(0, 2)) await b.fill(fresh, { timeout: 4000 }).catch(() => {});

    const done = await firstShown(frame, "button, input[type=submit], [role=button]", async (el) =>
      /^(submit|reset password|reset|save|change password|continue|confirm|update password|set password)$/i.test(await textOf(el)),
    );
    if (done) await pressIt(done);
    else await boxes[boxes.length - 1].press("Enter").catch(() => {});
    await page.waitForTimeout(5000);

    const text = ((await page.innerText("body").catch(() => "")) || "").toLowerCase();
    const refused = /does not meet|must contain|expired|not valid|no longer valid|do not match|cannot be (the same|reused)|previously used/.test(text);
    // Two password boxes still showing is the reset form still waiting.
    const still = (await shownPasswords()).length;
    if (refused || still >= 2) {
      console.log(`    password reset: the portal refused the new password (${still} password box(es) still showing)`);
      return false;
    }
    console.log("    password reset: the portal took the new password");
    // Back to where the application was, to sign in.
    await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(3500);
    await dismissBanners(page).catch(() => {});
    return true;
  } catch (e) {
    console.log(`    password reset did not complete: ${String(e?.message ?? e).split("\n")[0].slice(0, 100)}`);
    return false;
  }
}

/**
 * After a reset: sign in with the new password, unless the portal has already
 * let us in — a signed-in page has no password box and no Sign In to press.
 */
async function signInAfterReset(page, profile, job) {
  const frame = (await richestFrame(page)).frame;
  let wall = false;
  for (const b of await frame.$$("input[type=password]").catch(() => [])) {
    if (await b.isVisible().catch(() => false)) wall = true;
  }
  if (!wall) {
    for (const el of (await frame.$$("button, a, [role=button]").catch(() => [])).slice(0, 80)) {
      const t = ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (/^(sign|log)\s*in( with e-?mail)?$/i.test(t) && (await el.isVisible().catch(() => false))) { wall = true; break; }
    }
  }
  if (!wall) {
    console.log("    password reset: already signed in after the reset");
    return { ok: true, created: false };
  }
  return await ensureAccount(page, profile, job);
}

/**
 * Oracle Recruiting's first screen: an email address, a terms box, Next —
 * and then a code sent to that address before the application itself opens.
 *
 * There is no account and no password. The code is read from the connected
 * inbox the same way Greenhouse's is.
 */
/**
 * Oracle's address boxes: the zip, the street, the city.
 *
 * Each offers suggestions and keeps only a suggestion that was chosen; text
 * that was merely typed is shown in the box and then rejected at submit
 * ("The Address Line 1 field is required"). The suggestions arrive from the
 * portal's server, sometimes after several seconds, so they are waited for
 * and the typing is done once more if none come. The zip goes first because
 * its suggestion writes the city and state as the portal spells them.
 */
/**
 * Choose from one of Oracle's own lists, and know that it was chosen.
 *
 * Text typed into these boxes is not a choice: the box "holds a value" and
 * the form still says the field is required. A choice has been made when the
 * list has closed and the box shows the clear button it only shows for a
 * chosen value. This types, reads the rows whatever they are built from,
 * takes the matching one by key and then by click, and says which worked.
 */
async function oracleChoose(page, form, box, typed, wantRe, what) {
  const state = async () =>
    await box
      .evaluate((n) => {
        const shown = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const wrap = n.closest(".cx-select-container, .cx-select, .input-row") ?? n.parentElement;
        // What the page itself has recorded for this box, where it will
        // say. Text in the box is not a choice; this is.
        let model = null;
        try {
          const ko = window.ko;
          const d = ko?.dataFor?.(n);
          if (d) {
            const seen = {};
            for (const k of Object.keys(d).slice(0, 60)) {
              if (!/value|select|chosen|option|item|code/i.test(k)) continue;
              let v = d[k];
              try { if (typeof v === "function" && ko.isObservable?.(v)) v = v(); } catch { continue; }
              if (typeof v === "function") continue;
              seen[k] = v == null || v === "" ? "empty" : Array.isArray(v) ? `list of ${v.length}` : typeof v === "object" ? "object" : `${typeof v} of ${String(v).length}`;
              if (Object.keys(seen).length >= 8) break;
            }
            model = seen;
          }
        } catch {
          model = "unreadable";
        }
        return {
          holds: String(n.value ?? "").length,
          open: n.getAttribute("aria-expanded"),
          clear: shown(wrap?.querySelector('.icon-clear, [class*="clear" i]')),
          marked: n.getAttribute("aria-invalid"),
          model,
        };
      })
      .catch(() => null);
  const chosen = (st) => !!st && st.holds > 0 && st.open !== "true" && st.clear;
  const before = await state();
  if (chosen(before) && before.marked !== "true") {
    // Chosen, but is it the right one? A dialling code of +93 — the first
    // row of the list, taken by an earlier pass — is a choice too, and every
    // American number is invalid under it.
    const held = String(await box.inputValue().catch(() => "")).replace(/\s+/g, " ").trim().toLowerCase();
    const right = wantRe.test(held) || (/dialling/.test(what) && /^(\+?1|us|usa)$/.test(held));
    console.log(`    oracle ${what}: already chosen ${JSON.stringify(before)}, and it is ${right ? "the right one" : "not the one wanted; choosing again"}`);
    if (right) return true;
  }
  await box.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  await box.click({ timeout: 3000 }).catch(() => {});
  // Emptied only if it holds something. Emptying this box tells the page
  // "no country", and the page redraws the section for that; choosing one a
  // moment later asks for a second redraw, and whichever answer arrives last
  // wins. Twelve rounds ended with a country chosen and an empty box drawn
  // over it.
  if (String(await box.inputValue().catch(() => "")).length) {
    await box.fill("", { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(3500);
    await box.click({ timeout: 3000 }).catch(() => {});
  }
  if (String(typed)) await box.type(String(typed), { delay: 70 }).catch(() => {});
  // Nothing to type: the list is opened and read whole.
  else await page.keyboard.press("ArrowDown").catch(() => {});
  const listId = String((await box.getAttribute("aria-controls").catch(() => null)) ?? "").replace(/["\\]/g, "");
  const rows = async () => {
    const sel = listId
      ? ["li", "[role=row]", "[role=option]", ".cx-select__list-item", "[role=gridcell]"].map((r) => `[id="${listId}"] ${r}`).join(", ")
      : "[role=listbox] [role=option], ul[role=listbox] li, .cx-select__list-item";
    const out = [];
    for (const it of await form.$$(sel).catch(() => [])) {
      if (!(await it.isVisible().catch(() => false))) continue;
      const t = ((await it.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (!t || /loading|searching/i.test(t)) continue;
      out.push({ el: it, text: t });
      if (out.length >= 30) break;
    }
    return out;
  };
  const list = (await until(async () => { const l = await rows(); return l.length ? l : null; }, 9000, 400)) ?? [];
  // A row that is still being fetched is drawn like a row and takes no
  // press. Wait for one that is not, for as long as a slow list can take.
  const settled = async () => {
    const l = await rows();
    for (const r of l) {
      const cls = await r.el.evaluate((n) => (typeof n.className === "string" ? n.className : "")).catch(() => "");
      if (/cx-select__list-item/.test(cls) && !/loading|disabled|empty|no-results/i.test(cls)) return l;
    }
    return null;
  };
  const ready = await until(settled, 20_000, 500);
  if (ready) { list.length = 0; list.push(...ready); }
  const made = await Promise.all(list.slice(0, 3).map((r) => r.el.evaluate((n) => `${n.tagName}[${n.getAttribute("role") ?? ""}].${(typeof n.className === "string" ? n.className : "").trim().replace(/\s+/g, ".").slice(0, 90)}|${n.getAttribute("aria-disabled") ?? ""}|${n.getAttribute("aria-selected") ?? ""}`).catch(() => "?")));
  if (!ready) console.log(`    oracle ${what}: no row finished loading in twenty seconds`);
  const hit = list.find((r) => wantRe.test(r.text.toLowerCase()));
  let how = "nothing matched";
  if (hit) {
    // One press, on the row's own cell, where the pointer would be — and
    // then nothing at all until the page has finished what the choice sets
    // off.
    const cells = list.filter((r) => wantRe.test(r.text.toLowerCase()));
    const cell = cells[cells.length - 1] ?? hit;
    const b = await cell.el.boundingBox().catch(() => null);
    if (b) {
      await page.mouse.move(b.x + Math.min(b.width / 2, 40), b.y + b.height / 2).catch(() => {});
      await page.mouse.down().catch(() => {});
      await page.waitForTimeout(60);
      await page.mouse.up().catch(() => {});
      how = "by the mouse on its cell";
    } else {
      await cell.el.click({ timeout: 3000 }).catch(() => cell.el.click({ timeout: 3000, force: true }).catch(() => {}));
      how = "by click";
    }
    await page.waitForTimeout(4000);
  } else {
    await page.keyboard.press("Escape").catch(() => {});
    await box.fill("", { timeout: 2000 }).catch(() => {});
  }
  const after = await state();
  console.log(`    oracle ${what}: ${list.length} row(s) made of ${JSON.stringify(made)}; ${hit ? `taken ${how}` : how}; now ${JSON.stringify(after)}`);
  // A box the page replaced when it redrew the section cannot be read any
  // more; the press was made, and the form will say if it did not count.
  return chosen(after) || (!!hit && after === null);
}

/**
 * Every country and dialling-code box on the page, as it stands: how many
 * there are, and for each whether it is shown, how much it holds and whether
 * the form marks it. Printed at fixed moments, so that the moment a value
 * disappears can be read off the log rather than guessed at.
 */
async function oracleProbe(form, when) {
  const seen = await form
    .evaluate(() => {
      const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      return Array.from(document.querySelectorAll('input[id^="country-"]')).map((n) => {
        const wrap = n.closest(".cx-select-container, .cx-select, .input-row") ?? n.parentElement;
        const pill = wrap?.querySelector('[class*="pill" i], [class*="chip" i], [class*="selected" i], [class*="value" i]');
        return `${n.id}:${shown(n) ? "shown" : "hidden"}:${String(n.value ?? "").length}ch:${n.getAttribute("aria-invalid") === "true" ? "marked" : "ok"}:${n.disabled || n.readOnly ? "locked" : "open"}${pill ? `:beside it ${pill.tagName}.${(typeof pill.className === "string" ? pill.className : "").trim().split(/\s+/)[0]}(${(pill.innerText || "").trim().length}ch)` : ""}`;
      });
    })
    .catch(() => null);
  console.log(`    oracle probe, ${when}: ${JSON.stringify(seen)}`);
}

/**
 * Oracle's self-identification lists — gender, veteran status and the rest.
 * The owner's saved answer, matched from its first word so that "Male" is
 * never "Female"; where nothing is saved, the list's own way of declining.
 * Never a guess.
 */
/**
 * Which of a list's options is the answer on file, or -1. A state on file
 * as its two letters is its name in a list of names; nothing looser than a
 * whole-word match is taken.
 */
export function optionFor(options, answer) {
  const flat = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wants = [answer, STATE_NAMES[String(answer ?? "").trim().toUpperCase()]].map(flat).filter(Boolean);
  for (const w of wants) {
    const exact = options.findIndex((o) => flat(o) === w);
    if (exact >= 0) return exact;
  }
  // The same answer under another spelling (normalize.mjs): "US" in a list
  // that says "United States", "Bachelor's" in one that says "BA/BS".
  {
    const byMeaning = optionMeaning(options, answer);
    if (byMeaning >= 0) return byMeaning;
  }
  for (const w of wants) {
    if (w.length < 4) continue;
    // Part of an option only when it is part of exactly one: "college" in
    // a list with two kinds of college is not an answer.
    const hits = options.map((o, i) => (new RegExp(`(^| )${w.replace(/ /g, " +")}( |$)`).test(flat(o)) ? i : -1)).filter((i) => i >= 0);
    if (hits.length === 1) return hits[0];
  }
  return -1;
}

/**
 * Lists a form draws for itself over a real one it hides. The drawn list is
 * what a person presses; the real one underneath is what the form reads, and
 * takes an answer directly. Only where the list is empty and the answer on
 * file is one of its own options.
 */
async function listsBehindDrawnOnes(form, profile, lookupSaved) {
  let done = 0;
  for (const el of await form.$$("select").catch(() => [])) {
    try {
      if (await el.isVisible().catch(() => false)) continue;
      const about = await el
        .evaluate((n, read) => {
          // On the page: some frame around it is drawn, though it is not.
          let box = n.parentElement;
          let drawn = false;
          for (let d = 0; box && d < 4 && !drawn; d++, box = box.parentElement) {
            const r = box.getBoundingClientRect();
            drawn = r.width > 0 && r.height > 0;
          }
          if (!drawn || n.disabled) return null;
          const chosen = n.selectedIndex >= 0 ? n.options[n.selectedIndex] : null;
          const empty = !chosen || !String(chosen.value ?? "").trim() || /^(-|–|—|\s)*(please )?(select|choose)/i.test(chosen.text ?? "");
          if (!empty) return null;
          const label = (n.id && document.querySelector(`label[for="${CSS.escape(n.id)}"]`)?.innerText) || n.getAttribute("aria-label") || n.closest("fieldset, [class*=field i], [class*=Field]")?.querySelector("label, legend")?.innerText || n.name || "";
          return { label: String(label).replace(/\s+/g, " ").replace(/\*/g, "").trim().slice(0, 120), options: Array.from(n.options).map((o) => (o.text ?? "").replace(/\s+/g, " ").trim()), values: Array.from(n.options).map((o) => o.value) };
        })
        .catch(() => null);
      if (!about || !about.label || about.options.length < 2) continue;
      if (/captcha/i.test(about.label)) continue;
      const answer = String(lookupSaved(about.label) ?? answerQuestion(about.label, profile) ?? "").trim();
      let i = answer ? optionFor(about.options, answer) : -1;
      // Where to be based, asked as a list of the employer's places: the
      // one in the owner's state, else the remote one.
      if (i < 0 && /\b(where|which)\b.{0,40}\b(based|located|location|office|work from)\b|preferred (work )?location/i.test(about.label)) {
        const st = String(profile.state ?? "").trim().toUpperCase();
        i = st.length === 2 ? about.options.findIndex((o) => new RegExp(`,\\s*${st}\\b`).test(o)) : -1;
        if (i < 0) i = about.options.findIndex((o) => /\bremote\b/i.test(o));
      }
      if (i < 0 || !String(about.values[i] ?? "").trim()) {
        console.log(`    a list behind a drawn one, "${about.label.slice(0, 34)}": ${about.options.length} option(s), ${answer ? "the answer on file is not among them" : "no answer on file"}`);
        continue;
      }
      await el.selectOption({ index: i }, { force: true, timeout: 3000 });
      const held = await el.evaluate((n) => n.selectedIndex).catch(() => -1);
      console.log(`    a list behind a drawn one, "${about.label.slice(0, 34)}": answered -> ${held === i ? "held" : "did not hold"}`);
      if (held === i) done++;
    } catch {
      /* one list failing is not the form failing */
    }
  }
  return done;
}

/**
 * A search-and-pick box for the phone's country code, left empty. Each form
 * words the United States differently — "United States (+1)", "US +1",
 * "+1" — so it is found by what it is, not by one spelling. Only for a
 * number that is a US number.
 */
async function phoneCodeBoxes(page, form) {
  let done = 0;
  for (const el of await form.$$('input[role=combobox]').catch(() => [])) {
    try {
      if (!(await el.isVisible().catch(() => false))) continue;
      const label = String((await el.evaluate(readLabel).catch(() => "")) || "").toLowerCase();
      if (!/country code|dial(l?ing)? code|phone code/.test(label)) continue;
      if (String(await el.inputValue().catch(() => "")).trim()) continue;
      const drawn = await el
        .evaluate((n) => {
          let box = n.parentElement;
          for (let d = 0; box && d < 3; d++, box = box.parentElement) if ((box.innerText ?? "").trim().length > 0 && box.querySelector("button, svg")) return true;
          return false;
        })
        .catch(() => false);
      if (drawn) continue;
      const US = /united states(?!.*(minor|virgin|outlying))|\(\+1\)|^\+?1$|^us\b|\busa\b/i;
      let said = "no options shown";
      for (const typed of ["United States", "+1", ""]) {
        await el.click({ timeout: 3000 }).catch(() => {});
        await el.fill("", { timeout: 2000 }).catch(() => {});
        if (typed) await el.type(typed, { delay: 40 }).catch(() => {});
        await page.waitForTimeout(900);
        const options = [];
        for (const o of await form.$$("[role=option]").catch(() => [])) {
          if (await o.isVisible().catch(() => false)) options.push(o);
          if (options.length >= 300) break;
        }
        said = `${options.length} option(s) under "${typed}"`;
        for (const o of options) {
          const text = ((await o.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
          if (!US.test(text)) continue;
          await o.click({ timeout: 3000 }).catch(() => o.click({ force: true, timeout: 3000 }).catch(() => {}));
          await page.waitForTimeout(500);
          done++;
          said = "chosen";
          break;
        }
        if (said === "chosen") break;
      }
      if (said !== "chosen") await page.keyboard.press("Escape").catch(() => {});
      console.log(`    phone country code: ${said}`);
    } catch {
      /* one box failing is not the form failing */
    }
  }
  return done;
}

/**
 * Of the places an employer offers to be based in, the one in the owner's
 * state; failing that, the remote one; failing that, none.
 */
export function placeChoice(options, state) {
  const st = String(state ?? "").trim().toUpperCase();
  const name = STATE_NAMES[st];
  let i = st.length === 2 ? options.findIndex((o) => new RegExp(`,\\s*${st}\\b`).test(o) || (name && new RegExp(`\\b${name}\\b`, "i").test(o))) : -1;
  if (i < 0) i = options.findIndex((o) => /\bremote\b/i.test(o));
  return i;
}

/** "Where would you want to be based?", asked as a set of the employer's places. */
async function placeGroups(form, profile) {
  const sets = await form
    .evaluate(() => {
      const out = new Map();
      for (const el of document.querySelectorAll("input[type=radio]")) {
        const name = el.getAttribute("name");
        if (!name) continue;
        const lab = (el.closest("label")?.innerText || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText) || el.value || "").replace(/\s+/g, " ").trim();
        const g = out.get(name) ?? { name, options: [], ids: [], checked: false, ask: "" };
        g.options.push(lab.slice(0, 90));
        g.ids.push(el.id || "");
        g.checked = g.checked || el.checked;
        if (!g.ask) {
          let box = el.closest("fieldset, [role=group], [role=radiogroup]") ?? el.parentElement?.parentElement?.parentElement;
          let ask = (box?.querySelector("legend")?.innerText || "").trim();
          for (let d = 0; !ask && box && d < 3; d++, box = box.parentElement) ask = (box.querySelector("label, legend, p, span")?.innerText || "").trim();
          g.ask = ask.replace(/\s+/g, " ").slice(0, 140);
        }
        out.set(name, g);
      }
      return [...out.values()];
    })
    .catch(() => []);
  let done = 0;
  for (const g of sets) {
    if (g.checked || g.options.length < 2) continue;
    if (!/\b(where|which)\b.{0,50}\b(based|located|location|office|work from|work out of)\b|preferred (work )?location/i.test(`${g.ask} ${g.name}`)) continue;
    const i = placeChoice(g.options, profile.state);
    if (i < 0) continue;
    const id = g.ids[i] ? g.ids[i].replace(/["\\]/g, "") : null;
    const box = id ? await form.$(`[id="${id}"]`).catch(() => null) : (await form.$$(`input[name="${g.name.replace(/["\\]/g, "")}"]`).catch(() => []))[i];
    if (!box) continue;
    try {
      await box.check({ timeout: 3000 });
    } catch {
      const lab = id ? await form.$(`label[for="${id}"]`).catch(() => null) : null;
      if (lab) await lab.click({ timeout: 3000 }).catch(() => {});
      else await box.check({ force: true, timeout: 3000 }).catch(() => {});
    }
    if (await box.isChecked().catch(() => false)) {
      done++;
      console.log(`    where to be based: ${g.options.length} places offered; ${/remote/i.test(g.options[i]) ? "the remote one" : "the one in the owner's state"} chosen`);
    }
  }
  return done;
}

async function workFromBoxes(page, form, profile) {
  let done = 0;
  const st = String(profile.state ?? "").trim().toUpperCase();
  const tries = [profile.city && STATE_NAMES[st] ? `${profile.city}, ${STATE_NAMES[st]}` : "", profile.city && st ? `${profile.city}, ${st}` : "", STATE_NAMES[st] ?? "", "United States"].filter(Boolean);
  for (const el of await form.$$('input[role=combobox]').catch(() => [])) {
    try {
      if (!(await el.isVisible().catch(() => false))) continue;
      const label = String((await el.evaluate(readLabel).catch(() => "")) || "").toLowerCase();
      if (!/where (do|will|would) you (plan to |intend to |want to )?(work|be based|be located)|where are you (located|based)\b/.test(label)) continue;
      if (String(await el.inputValue().catch(() => "")).trim()) continue;
      const held = await el
        .evaluate((n) => {
          let box = n.parentElement;
          for (let d = 0; box && d < 4; d++, box = box.parentElement) {
            if (box.querySelector('[class*="singleValue" i], [class*="single-value" i], [class*="multiValue" i], [class*="multi-value" i]')) return true;
          }
          return false;
        })
        .catch(() => false);
      if (held) continue;
      let said = "nothing offered";
      for (const typed of tries) {
        await el.click({ timeout: 3000 }).catch(() => {});
        await el.fill("", { timeout: 2000 }).catch(() => {});
        await el.type(typed, { delay: 35 }).catch(() => {});
        await page.waitForTimeout(1100);
        const options = [];
        for (const o of await form.$$("[role=option]").catch(() => [])) {
          if (await o.isVisible().catch(() => false)) options.push(o);
          if (options.length >= 40) break;
        }
        const need = typed.toLowerCase().split(",")[0];
        let hit = null;
        for (const o of options) {
          const text = ((await o.innerText().catch(() => "")) || "").toLowerCase();
          if (text.includes(need) && !/no (options|results)/.test(text)) { hit = o; break; }
        }
        said = `${options.length} option(s) under the ${typed === "United States" ? "country" : typed.includes(",") ? "town" : "state"}`;
        if (!hit) continue;
        await hit.click({ timeout: 3000 }).catch(() => hit.click({ force: true, timeout: 3000 }).catch(() => {}));
        await page.waitForTimeout(500);
        done++;
        said += "; chosen";
        break;
      }
      if (!/chosen$/.test(said)) await page.keyboard.press("Escape").catch(() => {});
      console.log(`    where to work from: ${said}`);
    } catch {
      /* one box failing is not the form failing */
    }
  }
  return done;
}

/**
 * A veteran question in a search-and-pick box that did not keep its answer.
 * Chosen again from the open list without typing into it. Only a plain
 * denial is chosen this way, and only when a denial is the answer on file;
 * anything else is left for the ordinary path or the owner.
 */
async function veteranBoxes(page, form, profile, lookupSaved) {
  let done = 0;
  for (const el of await form.$$('input[role=combobox]').catch(() => [])) {
    try {
      if (!(await el.isVisible().catch(() => false))) continue;
      const label = String((await el.evaluate(readLabel).catch(() => "")) || "");
      if (!/veteran/i.test(label) || /agency|organi[sz]ation|program/i.test(label)) continue;
      if (String(await el.inputValue().catch(() => "")).trim()) continue;
      const words = await el.evaluate((n) => (n.parentElement?.parentElement?.innerText ?? "").trim().length).catch(() => 0);
      if (words > 0) continue;
      const want = String(lookupSaved(label) ?? answerQuestion(label, profile) ?? "");
      if (!/\b(not|no)\b/i.test(want) || /prefer|decline|choose not/i.test(want)) continue;
      await el.click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(900);
      let said = "the list did not open";
      const options = [];
      for (const o of await form.$$("[role=option]").catch(() => [])) if (await o.isVisible().catch(() => false)) options.push(o);
      if (options.length) said = `${options.length} option(s), none a plain denial`;
      for (const o of options) {
        const text = ((await o.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
        if (!/\b(not|neither)\b/i.test(text) || /identify as|choose not|decline|prefer not/i.test(text)) continue;
        await o.click({ timeout: 3000 }).catch(() => o.click({ force: true, timeout: 3000 }).catch(() => {}));
        await page.waitForTimeout(600);
        const kept = await el.evaluate((n) => (n.value || n.parentElement?.parentElement?.innerText || "").trim().length).catch(() => 0);
        said = kept ? "chosen again, and kept" : "chosen again, not kept";
        if (kept) done++;
        break;
      }
      if (!/kept$/.test(said) || /not kept/.test(said)) await page.keyboard.press("Escape").catch(() => {});
      console.log(`    veteran question: ${said}`);
    } catch {
      /* one box failing is not the form failing */
    }
  }
  return done;
}

/** Which self-identification a set of boxes is asking for, or null. */
export function selfIdTopic(text) {
  const t = String(text ?? "").toLowerCase();
  if (/transgender/.test(t)) return "transgender";
  if (/sexual ?orientation|lgbt/.test(t)) return "sexual orientation";
  if (/gender|pronoun|\bsex\b/.test(t)) return "gender";
  if (/hispanic|latino/.test(t) && !/race/.test(t)) return "hispanic or latino";
  if (/race|ethnic/.test(t)) return "race or ethnicity";
  if (/veteran/.test(t)) return "veteran status";
  if (/disab/.test(t)) return "disability";
  return null;
}

const SELF_ID_DECLINE = /prefer not|decline|don'?t wish|do not wish|do not want to|don'?t want to|choose not|not to answer|rather not|not (to )?disclose|not to say|not specified|undisclosed|not to self/i;

/**
 * Which of a set's options to tick: the one that is the saved answer in the
 * set's own words, else the one that declines, else none. Never a guess.
 */
export function selfIdChoice(options, saved, declineByDefault = true) {
  const flat = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const mine = flat(saved);
  if (mine && !SELF_ID_DECLINE.test(String(saved))) {
    const exact = options.findIndex((o) => flat(o) === mine);
    if (exact >= 0) return exact;
    // "Man" for a saved "Male", "Woman" for "Female": the same answer.
    const same = { male: /^(man|male)$/, female: /^(woman|female)$/, man: /^(man|male)$/, woman: /^(woman|female)$/ }[mine];
    if (same) {
      const i = options.findIndex((o) => same.test(flat(o)));
      if (i >= 0) return i;
    }
    const whole = options.findIndex((o) => new RegExp(`(^| )${mine.replace(/ /g, " +")}( |$)`).test(flat(o)) && !/\bnot\b|\bnon\b/.test(flat(o)));
    if (whole >= 0) return whole;
  }
  // The set's own way of declining: for an answer that itself declines (the
  // person's standing choice); for nothing on file only while declining is
  // still chosen for everybody (intel.mjs).
  if (!declineByDefault && !SELF_ID_DECLINE.test(String(saved ?? ""))) return -1;
  const no = options.findIndex((o) => SELF_ID_DECLINE.test(String(o)));
  return no >= 0 ? no : -1;
}

async function selfIdGroups(form, profile, lookupSaved) {
  // Each unanswered set, by the name its boxes share.
  const sets = await form
    .evaluate(() => {
      const out = new Map();
      for (const el of document.querySelectorAll('input[type=checkbox], input[type=radio]')) {
        const name = el.getAttribute("name");
        if (!name) continue;
        const r = el.getBoundingClientRect();
        const seen = r.width > 0 || r.height > 0 || !!el.closest("label") || !!document.querySelector(`label[for="${CSS.escape(el.id || "-")}"]`);
        if (!seen) continue;
        const lab = (el.closest("label")?.innerText || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText) || el.getAttribute("aria-label") || el.value || "").replace(/\s+/g, " ").trim();
        const g = out.get(name) ?? { name, options: [], ids: [], checked: false, ask: "" };
        g.options.push(lab.slice(0, 90));
        g.ids.push(el.id || "");
        g.checked = g.checked || el.checked;
        if (!g.ask) {
          const box = el.closest("fieldset, [role=group], [role=radiogroup]") ?? el.parentElement?.parentElement?.parentElement;
          g.ask = (box?.querySelector("legend")?.innerText || box?.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 140);
        }
        out.set(name, g);
      }
      return [...out.values()];
    })
    .catch(() => []);
  let done = 0;
  for (const g of sets) {
    if (g.checked || g.options.length < 2) continue;
    const topic = selfIdTopic(`${g.name} ${g.ask}`);
    if (!topic) continue;
    const saved = String(lookupSaved(g.ask || topic) ?? answerQuestion(topic, profile) ?? "").trim();
    const i = selfIdChoice(g.options, saved, DECLINE_BY_DEFAULT);
    if (i < 0) {
      console.log(DECLINE_BY_DEFAULT ? `    self-identification "${topic}": ${g.options.length} boxes, none of them a way to decline; left` : `    self-identification "${topic}": ${g.options.length} boxes left as they are: nothing is chosen for the person`);
      continue;
    }
    const sel = g.ids[i] ? `[id="${g.ids[i].replace(/["\\]/g, "")}"]` : null;
    const box = sel ? await form.$(sel).catch(() => null) : (await form.$$(`input[name="${g.name.replace(/["\\]/g, "")}"]`).catch(() => []))[i];
    if (!box) continue;
    try {
      await box.check({ timeout: 3000 });
    } catch {
      // Drawn boxes cover the real one: the label is what a person presses.
      const lab = g.ids[i] ? await form.$(`label[for="${g.ids[i].replace(/["\\]/g, "")}"]`).catch(() => null) : null;
      if (lab) await lab.click({ timeout: 3000 }).catch(() => {});
      else await box.check({ force: true, timeout: 3000 }).catch(() => {});
    }
    if (await box.isChecked().catch(() => false)) {
      done++;
      console.log(`    self-identification "${topic}": ${saved && !SELF_ID_DECLINE.test(g.options[i]) ? "the saved answer" : "declined"}, as the form words it`);
    }
  }
  return done;
}

async function oracleSelfId(page, form, profile, lookupSaved) {
  let done = 0;
  for (const box of await form.$$('input[id^="US-STANDARD-ORA_" i]').catch(() => [])) {
    if (!(await box.isVisible().catch(() => false))) continue;
    const id = String((await box.getAttribute("id").catch(() => "")) ?? "");
    const what = /GENDER/i.test(id) ? "gender" : /VETERAN/i.test(id) ? "veteran status" : /DISAB/i.test(id) ? "disability" : /ETHNIC|RACE/i.test(id) ? "race or ethnicity" : null;
    if (!what) continue;
    const saved = String(answerQuestion(what, profile) ?? lookupSaved(what) ?? "").trim();
    // Nothing on file and no standing choice: left as it is (intel.mjs).
    if (!saved && !DECLINE_BY_DEFAULT) continue;
    const esc = (t) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const DECLINE = /prefer not|decline|don'?t wish|do not wish|choose not|not to answer|rather not|not disclose|not specified|undisclosed/;
    // The saved answer in the list's own words. "I am not a veteran" and
    // "Not a Protected Veteran" are one answer; held to the letter, the
    // second was emptied to make room for the first, which the list does
    // not have, and the question went out blank.
    let want = DECLINE;
    let typed = "";
    if (saved && (DECLINE.test(saved.toLowerCase()) || (!DECLINE_BY_DEFAULT && declinesToSay(saved)))) {
      want = DECLINE;
    } else if (saved && what === "veteran status" && /\b(not|no|non|never)\b/i.test(saved)) {
      want = /\bnot (a |an )?(protected |u\.?s\.? )?veteran\b|^i am not\b|^no\b|^non-?veteran|never served/;
    } else if (saved && what === "disability" && /^no\b|\b(do not|don'?t) have\b|\bnot have\b/i.test(saved)) {
      want = /^no\b|do not have|don'?t have|not have a disab/;
    } else if (saved) {
      want = new RegExp(`^${esc(saved)}\\b`);
      typed = saved.slice(0, 12);
    }
    if (await oracleChoose(page, form, box, typed, want, `${what} (${saved ? "the saved answer" : "nothing is saved, so declining"})`)) done++;
  }
  return done;
}

async function oracleAddress(page, form, profile) {
  let done = 0;
  // The country leads: the zip and street suggestions are looked up within
  // it, and a country that was typed but not chosen yields none.
  const parts = [
    ["country", "United States"],
    ["addressLine1", profile?.address],
    ["city", profile?.city],
    // The zip last: choosing a city after it emptied the zip again, and
    // Oracle then refused the form for "ZIP Code is required".
    ["postalCode", profile?.postal_code],
  ];
  for (const [stem, value] of parts) {
    if (!value) continue;
    // By the whole id. "country-" alone also matched the phone number's
    // dialling-code box, country-codes-dropdownphoneNumber, and the country
    // was being typed into that.
    let box = null;
    for (const c of await form.$$(`input[id^="${stem}-"]`).catch(() => [])) {
      const id = (await c.getAttribute("id").catch(() => "")) ?? "";
      if (new RegExp(`^${stem}-\\d+$`).test(id) && (await c.isVisible().catch(() => false))) { box = c; break; }
    }
    if (!box) continue;
    const held = String(await box.inputValue().catch(() => "")).trim();
    const chosenBefore = await box.getAttribute("data-applypilot-chosen").catch(() => null);
    if (held && chosenBefore) continue;
    // A country the portal itself is showing, and not complaining about, is
    // left alone.
    // Whatever it is called there — "United States", "United States of
    // America", "US" — a country the portal filled in itself and does not
    // mark is the portal's own choice from its own list. Typing over it left
    // text in the box and nothing chosen: the box "held a value" and the
    // form said "The Country field is required" at the end, and redrawing
    // the address under it unsettled the phone number as well.
    if (stem === "country") {
      const ok = await oracleChoose(page, form, box, "United States", /^united states( of america)?$/, "country");
      if (ok) {
        await box.evaluate((n) => n.setAttribute("data-applypilot-chosen", "1")).catch(() => {});
        done++;
      }
      // Choosing the country redraws the address section under it.
      await page.waitForTimeout(3500);
      continue;
    }

    await box.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    const listId = String((await box.getAttribute("aria-controls").catch(() => null)) ?? "").replace(/["\\]/g, "");
    // The list says "loading" for a while after the typing stops; its items
    // are rows of the portal's own, not ordinary options.
    const items = async () =>
      listId
        ? await form.$$(`[id="${listId}"] .cx-select__list-item:not(.cx-select__list-item--loading), [id="${listId}"] [role=option], [id="${listId}"] li[role=row], [id="${listId}"] [role=gridcell]`).catch(() => [])
        : [];
    let found = [];
    for (let attempt = 0; attempt < 2 && !found.length; attempt++) {
      await box.click({ timeout: 3000 }).catch(() => {});
      await box.fill("", { timeout: 3000 }).catch(() => {});
      await box.type(String(value), { delay: 60 + attempt * 60 }).catch(() => {});
      found = (await until(async () => { const l = await items(); return l.length ? l : null; }, 9000, 400)) ?? [];
    }

    let took = false;
    if (found.length) {
      // The item that says what was typed, exactly for the country — "United
      // States Minor Outlying Islands" is also on that list — and otherwise
      // the first that contains it.
      const want = String(value).trim().toLowerCase();
      let pick = null;
      for (const it of found.slice(0, 12)) {
        const t = ((await it.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim().toLowerCase();
        if (stem === "country" ? t === want : t.includes(want)) {
          // "Princeton" is a town in more than one state.
          const st = String(profile?.state ?? "").trim().toLowerCase();
          if (stem === "city" && st && !new RegExp(`\\b${st}\\b`).test(t) && !pick) { pick = it; continue; }
          pick = it;
          break;
        }
      }
      if (!pick && stem !== "country") pick = found[0];
      if (pick) {
        await pick.click({ timeout: 3000 }).catch(() => pick.click({ timeout: 3000, force: true }).catch(() => {}));
        await box.evaluate((n) => n.setAttribute("data-applypilot-chosen", "1")).catch(() => {});
        took = true;
      }
    }
    if (!took) await page.keyboard.press("Tab").catch(() => {});
    // Choosing the country redraws the address section under it.
    await page.waitForTimeout(stem === "country" ? 3500 : 1500);
    const kept = String(await box.inputValue().catch(() => "")).trim();
    console.log(`    oracle: ${stem} ${took ? `chose 1 of ${found.length} suggestion(s)` : `had ${found.length} suggestion(s), none chosen`}; ${kept ? "holds a value" : "is empty"}`);
    if (kept) done++;
  }
  // The dialling code beside the phone number: chosen, or the number under
  // it cannot be judged — "Phone Number Country code: Enter a valid number."
  for (const c of await form.$$('input[id^="country-codes-dropdown"]').catch(() => [])) {
    if (!(await c.isVisible().catch(() => false))) continue;
    await oracleChoose(page, form, c, "United States", /united states(?!.*(minor|virgin|outlying))|^\+?1$/, "dialling code");
    break;
  }
  // The phone number as the ten digits and nothing else. The portal reads
  // one in from the resume with its punctuation, or with the country's 1 in
  // front, and then refuses its own reading: "Enter a valid number."
  {
    const ten = String(profile?.phone ?? "").replace(/\D+/g, "").replace(/^1(?=\d{10}$)/, "");
    if (ten.length === 10) {
      for (const box of await form.$$('input[type="tel"]').catch(() => [])) {
        if (!(await box.isVisible().catch(() => false))) continue;
        const held = String(await box.inputValue().catch(() => ""));
        const marked = (await box.getAttribute("aria-invalid").catch(() => null)) === "true";
        // Ten digits the form does not mark are left exactly as they are.
        if (!marked && held.replace(/\D+/g, "").replace(/^1(?=\d{10}$)/, "").length === 10) continue;
        await box.click({ timeout: 3000 }).catch(() => {});
        await box.fill("", { timeout: 3000 }).catch(() => {});
        await box.type(ten, { delay: 40 }).catch(() => {});
        await page.keyboard.press("Tab").catch(() => {});
        await page.waitForTimeout(500);
        const after = (await box.getAttribute("aria-invalid").catch(() => null)) === "true";
        console.log(`    oracle: phone number set as ten digits (it held ${held.replace(/\D+/g, "").length} digit(s) in ${held.length} character(s)); the form ${after ? "still marks it" : "does not mark it"}`);
        if (!after) done++;
        break;
      }
    }
  }
  return done;
}

/**
 * Oracle's screening questions: a row of pill buttons per question, which the
 * general pass does not see because they are neither inputs nor dropdowns.
 * Sherwin-Williams refused an application over seven of them.
 *
 * Answered with the same rules as every other question. A form of address
 * ("Title: Dr / Miss / Mr") and anything with no answer on file are left.
 */
async function oraclePills(page, form, profile, job, lookupSaved = () => null) {
  let done = 0;
  // The questions are drawn as the page is scrolled: one was on screen when
  // this first looked and six more were further down. So look, scroll to the
  // last one seen, and look again until nothing new turns up.
  let seen = 0;
  let hidden = 0;
  const tally = { already: 0, unlabelled: 0, address: 0 };
  for (let round = 0; round < 5; round++) {
  let groups = (await form.$$('[role=radiogroup]:has(button[role=radio].cx-select-pill-section):not([data-applypilot-seen])').catch(() => [])).slice(0, 40);
  if (!groups.length) {
    // Four of Sherwin-Williams' seventeen were not in the page until it was
    // scrolled to the end; Oracle's issue list then stopped on each of them
    // with neither pill chosen.
    await form.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      for (const e of document.querySelectorAll("main, [class*=scroll i], [class*=content i]")) {
        if (e.scrollHeight > e.clientHeight + 40) e.scrollTop = e.scrollHeight;
      }
    }).catch(() => {});
    await page.keyboard.press("End").catch(() => {});
    await page.waitForTimeout(1500);
    groups = (await form.$$('[role=radiogroup]:has(button[role=radio].cx-select-pill-section):not([data-applypilot-seen])').catch(() => [])).slice(0, 40);
  }
  if (!groups.length) break;
  hidden = 0;
  seen = 0;
  for (const group of groups) {
    try {
      seen++;
      await group.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => {});
      // A question on a later screen is in the page already, unseen. It is
      // only counted as dealt with once it has actually been on screen.
      if (!(await group.isVisible().catch(() => false))) { hidden++; continue; }
      await group.evaluate((g) => g.setAttribute("data-applypilot-seen", "1")).catch(() => {});
      const pills = await group.$$('button[role=radio]').catch(() => []);
      if (!pills.length) continue;
      let already = false;
      for (const b of pills) {
        if ((await b.getAttribute("aria-checked").catch(() => null)) === "true") { already = true; break; }
      }
      if (already) { tally.already++; continue; }
      const label = String(
        (await group
          .evaluate((g) => {
            const row = g.closest(".input-row");
            const l = row?.querySelector("label");
            const own = (l?.innerText ?? g.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").replace(/\*\s*$/, "").trim();
            // A question that ends on a colon keeps its list under it, in
            // the same row or the block the row sits in.
            if (!/:\s*$/.test(own)) return own;
            const tidy = (t) =>
              String(t ?? "")
                .replace(/\s+/g, " ")
                .replace(/this info is required\.?/gi, " ")
                .replace(/\(\d+ out of \d+ issues?\)/gi, " ")
                .replace(/\s+(yes|no)(\s+(yes|no))?\s*$/i, "")
                .trim();
            for (const scope of [row, row?.parentElement]) {
              const t = tidy(scope?.innerText);
              if (t.length > own.length + 3 && t.length < 700 && t.includes(own.slice(0, 20))) return t.slice(t.indexOf(own.slice(0, 20)));
            }
            return own;
          })
          .catch(() => "")) || "",
      );
      if (!label) { tally.unlabelled++; continue; }
      const l = label.toLowerCase();
      if (/^(title|prefix|salutation|suffix)\b/.test(l)) { tally.address++; continue; }
      const texts = [];
      for (const b of pills) texts.push(((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim());
      let want = answerQuestion(l, profile) ?? livesInListedState(label, profile) ?? lookupSaved(l) ?? lastResort(l, profile, job);
      // How much travel, offered as percentages with nothing on file: the
      // least on offer, which promises nothing the owner has not agreed to.
      if ((want === null || want === undefined || want === "") && /travel/.test(l) && texts.length > 1 && texts.every((t) => /^\d{1,3}\s*%$/.test(t))) {
        want = [...texts].sort((x, y) => parseInt(x, 10) - parseInt(y, 10))[0];
        console.log(`    oracle question "${label.slice(0, 50)}": nothing on file, so the least travel on offer`);
      }
      if (want === null || want === undefined || want === "") {
        console.log(`    oracle question "${label.slice(0, 220)}" has no answer on file; offered ${JSON.stringify(texts.slice(0, 6))}`);
        continue;
      }
      const picks = texts.map((t, k) => ({ el: pills[k], text: t }));
      const chosen = bestOption(picks, want, l);
      if (!chosen) {
        console.log(`    oracle question "${label.slice(0, 50)}" wanted ${JSON.stringify(String(want).slice(0, 20))}; offered ${JSON.stringify(texts.slice(0, 6))}`);
        continue;
      }
      await chosen.el.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
      await chosen.el.click({ timeout: 3000 }).catch(() => chosen.el.click({ timeout: 3000, force: true }).catch(() => {}));
      await page.waitForTimeout(350);
      const on = (await chosen.el.getAttribute("aria-checked").catch(() => null)) === "true";
      console.log(`    oracle question "${label.slice(0, 50)}" -> "${chosen.text.slice(0, 20)}"${on ? "" : " (did not take)"}`);
      if (on) done++;
    } catch (e) {
      // One question failing must not stop the rest — but say so: a missing
      // name in here once skipped every question in silence.
      console.log(`    oracle question skipped: ${String(e?.message ?? e).slice(0, 60)}`);
    }
  }
  await page.waitForTimeout(700);
  }
  if (seen || done) console.log(`    oracle: pill questions — ${done} answered now, ${hidden} on other screens, ${JSON.stringify(tally)}`);
  return done;
}

/**
 * Type into one of Oracle's lookup boxes and click the item `pick` chooses
 * from what it offers. Returns the chosen item's words, or null.
 */
async function oracleLookup(page, form, box, typed, pick) {
  await box.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  const listId = String((await box.getAttribute("aria-controls").catch(() => null)) ?? "").replace(/["\\]/g, "");
  const ROWS = [".cx-select__list-item:not(.cx-select__list-item--loading)", "[role=option]", "[role=gridcell]"];
  const items = async () => {
    const own = listId ? await form.$$(ROWS.map((r) => `[id="${listId}"] ${r}`).join(", ")).catch(() => []) : [];
    if (own.length) return own;
    // A list that the box does not name: whichever one is showing.
    const out = [];
    for (const it of await form.$$(`[role=listbox] [role=option], .cx-select__list .cx-select__list-item:not(.cx-select__list-item--loading), ul[role=listbox] li`).catch(() => [])) {
      if (await it.isVisible().catch(() => false)) out.push(it);
      if (out.length >= 60) break;
    }
    return out;
  };
  let found = [];
  for (let attempt = 0; attempt < 2 && !found.length; attempt++) {
    await box.click({ timeout: 3000 }).catch(() => {});
    await box.fill("", { timeout: 3000 }).catch(() => {});
    await box.type(String(typed), { delay: 60 + attempt * 60 }).catch(() => {});
    found = (await until(async () => { const l = await items(); return l.length ? l : null; }, attempt ? 6000 : 9000, 400)) ?? [];
  }
  if (!found.length) {
    // A plain list, which typing does not search: opened and read whole.
    await box.fill("", { timeout: 2000 }).catch(() => {});
    await box.click({ timeout: 3000 }).catch(() => {});
    await page.keyboard.press("ArrowDown").catch(() => {});
    found = (await until(async () => { const l = await items(); return l.length ? l : null; }, 4000, 400)) ?? [];
    if (!found.length) {
      const what = await box.evaluate((n) => `${n.tagName}:${n.getAttribute("type") ?? ""}:${n.getAttribute("role") ?? ""}:${n.readOnly ? "readonly" : "typed"}:${n.getAttribute("aria-controls") ? "names a list" : "names no list"}:${String(n.id || "").replace(/\d+/g, "N").slice(0, 30)}`).catch(() => "?");
      console.log(`    oracle list: nothing was offered by a box that is ${what}`);
    }
  }
  const texts = [];
  for (const it of found.slice(0, 40)) texts.push(((await it.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim());
  const k = texts.length ? pick(texts) : -1;
  if (k < 0 || !found[k]) {
    await page.keyboard.press("Escape").catch(() => {});
    return null;
  }
  await found[k].click({ timeout: 3000 }).catch(() => found[k].click({ timeout: 3000, force: true }).catch(() => {}));
  await page.waitForTimeout(900);
  return texts[k];
}

/**
 * Press the SAVE of the entry that is open. Every entry on the page has one,
 * most of them hidden, and the first in the page is rarely the one on screen.
 * Returns true when no SAVE is left showing afterwards.
 */
async function oracleSave(page, form) {
  const showing = async () => {
    const out = [];
    for (const b of await form.$$("button").catch(() => [])) {
      if (!(await b.isVisible().catch(() => false))) continue;
      const t = ((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (/^save$/i.test(t)) out.push(b);
    }
    return out;
  };
  const buttons = await showing();
  if (!buttons.length) return false;
  const b = buttons[buttons.length - 1];
  await b.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => {});
  await b.click({ timeout: 3000 }).catch(() => b.evaluate((n) => n.click()).catch(() => {}));
  await page.waitForTimeout(2500);
  const left = (await showing()).length;
  if (left) {
    // What the entry still objects to, by what the boxes are.
    const still = await form
      .evaluate(() => {
        const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        return Array.from(document.querySelectorAll('input, select, textarea'))
          .filter((c) => shown(c) && (c.getAttribute("aria-invalid") === "true" || ((c.required || c.getAttribute("aria-required") === "true") && !String(c.value ?? "").trim())))
          .map((c) => String(c.id || c.getAttribute("name") || c.tagName).replace(/\d+/g, "N").slice(0, 34))
          .slice(0, 8);
      })
      .catch(() => []);
    console.log(`    oracle entry: SAVE pressed and the entry stayed open; it still marks ${JSON.stringify(still)}`);
  }
  return left === 0;
}

/**
 * The half of "title, employer" a portal's reader of the resume lost, found
 * beside the half it kept.
 *
 * Every portal that reads a resume into boxes does this: an employer with no
 * title, or a title with no employer, and a form that will not go on until
 * both are there. The missing half is on the same line of the resume as the
 * half that was kept, or — where the resume gives one field to a line — on
 * the line beside it. Returns "" when the resume does not show it; nothing
 * is ever made up to fill the box.
 */
function otherHalfOnResume(resumeText, kept, want) {
  const anchor = String(kept ?? "").trim();
  if (!anchor || !resumeText) return "";
  const low = anchor.toLowerCase();
  const lines = String(resumeText).split(/\r?\n/).map((x) => x.trim());
  let at = lines.findIndex((x) => x.toLowerCase().includes(low));
  let key = low;
  if (at < 0) {
    // "Staples, Inc." in the box and "Staples" on the resume.
    const w = low.replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((x) => x.length > 2 && !/^(inc|llc|ltd|corp|the|and|company)$/.test(x));
    for (const cand of [w.slice(0, 2).join(" "), w[0]]) {
      if (!cand || cand.length < 4) continue;
      at = lines.findIndex((x) => x.toLowerCase().includes(cand));
      if (at >= 0) { key = cand; break; }
    }
  }
  if (at < 0) return "";
  const DATE = /\b(19|20)\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\b|present|current/gi;
  const clean = (b) => b.replace(DATE, " ").replace(/[()]/g, " ").replace(/\s+/g, " ").replace(/^[-–—|•·,\s]+|[-–—|•·,\s]+$/g, "").trim();
  const usable = (b) => b.length > 1 && b.length < 70 && !b.toLowerCase().includes(key) && !low.includes(b.toLowerCase()) && !/^[-•*]/.test(b) && !/^(experience|work history|employment|education|skills|summary)\b/i.test(b);
  // A place ("Princeton, NJ") is on these lines too and is neither half.
  const notPlace = (b) => !/^[A-Z]{2}$/.test(b) && !/\b(nj|ny|pa|ct|new jersey|new york|remote)\b/i.test(b);
  const bits = lines[at].split(/\s*(?:\||•|·|–|—|\sat\s|,|\s-\s)\s*/i).map(clean).filter(usable);
  const onLine = bits.find(notPlace);
  if (onLine) return onLine;
  // One field to a line — title, place, employer, dates — puts the title two
  // lines above the employer and the employer two below.
  const order = want === "employer" ? [1, 2, -1, -2] : [-1, -2, 1, 2];
  for (const near of order.map((d) => lines[at + d])) {
    const c = clean(String(near ?? ""));
    if (!usable(c) || !notPlace(c)) continue;
    if (/^(present|current)?$/i.test(c)) continue;
    return c.split(/\s*(?:\||•|·|,)\s*/)[0];
  }
  return "";
}

/**
 * Workday's work history, where its reader of the resume left an entry with
 * a title and no company, or a company and no title.
 *
 * Merck's form filled twenty-four boxes and stopped on one: "Company" on the
 * fifth entry. The missing half is taken from the resume, beside the half
 * that is there. Where the resume does not show it, the entry is removed —
 * it is one the portal mis-read, the resume itself is attached, and a form
 * that cannot be finished sends nothing at all.
 */
async function workdayWorkHistory(page, form, profile) {
  let done = 0;
  const resume = String(profile?.resume_text ?? "");
  const boxes = await form.$$('input[id^="workExperience-"]').catch(() => []);
  const seen = new Set();
  for (const box of boxes) {
    const id = String((await box.getAttribute("id").catch(() => "")) || "");
    const m = id.match(/^(workExperience-\d+)--(companyName|jobTitle)$/);
    if (!m || seen.has(m[1])) continue;
    if (!(await box.isVisible().catch(() => false))) continue;
    const partnerId = `${m[1]}--${m[2] === "companyName" ? "jobTitle" : "companyName"}`;
    const partner = await form.$(`[id="${partnerId}"]`).catch(() => null);
    if (!partner) continue;
    const mine = String(await box.inputValue().catch(() => "")).trim();
    const theirs = String(await partner.inputValue().catch(() => "")).trim();
    if ((mine && theirs) || (!mine && !theirs)) { if (mine && theirs) seen.add(m[1]); continue; }
    seen.add(m[1]);
    const empty = mine ? partner : box;
    const want = (mine ? partnerId : id).endsWith("companyName") ? "employer" : "title";
    const value = otherHalfOnResume(resume, mine || theirs, want);
    if (value) {
      await empty.click({ timeout: 3000 }).catch(() => {});
      await empty.fill(value, { timeout: 4000 }).catch(() => {});
      await page.keyboard.press("Tab").catch(() => {});
      console.log(`    work history: the ${want === "employer" ? "company" : "job title"} an entry lacked was taken from the resume`);
      done++;
      continue;
    }
    // Not on the resume beside what the entry has: the entry goes.
    const gone = await box
      .evaluate((n, stem) => {
        let block = n.parentElement;
        for (let k = 0; block && k < 12; k++, block = block.parentElement) {
          const marks = `${block.getAttribute("data-automation-id") || ""} ${block.getAttribute("data-fkit-id") || ""} ${block.id || ""}`;
          if (marks.includes(stem) && block.querySelectorAll("input").length >= 2) break;
        }
        if (!block) return false;
        const del = Array.from(block.querySelectorAll("button")).find(
          (b) => /^(delete|remove)$/i.test((b.innerText || "").trim()) || /delete|remove/i.test(b.getAttribute("data-automation-id") || "") || /^(delete|remove)\b/i.test(b.getAttribute("aria-label") || ""),
        );
        if (!del) return false;
        del.click();
        return true;
      }, m[1])
      .catch(() => false);
    console.log(`    work history: an entry with no ${want === "employer" ? "company" : "job title"}, and none beside it on the resume — ${gone ? "the entry was removed" : "no way to remove it was found"}`);
    if (gone) {
      done++;
      await page.waitForTimeout(800);
    }
  }
  return done;
}

/**
 * A licence or certification entry: one box, chosen from the employer's list.
 *
 * Oracle's reader makes one of these for each certification it finds on the
 * resume, and the form refuses to go on until each holds a choice from the
 * list. There are only two honest things to do with one:
 *
 *   - choose the list's entry for a certification the resume actually names,
 *     where the list has it; or
 *   - take the entry off the application, where the list does not. The
 *     certification is still on the resume that is attached.
 *
 * What is never done is choose something near it. A list of licences is a
 * list of claims, and "the closest one" is a claim the owner did not make.
 * An entry found already holding something the resume does not name — which
 * is what the first version of this left behind — is treated the same way:
 * corrected if it can be, removed if it cannot.
 *
 * Returns "chosen", "removed", "kept" or "left".
 */
async function oracleCertificate(page, form, profile, resume, tileText, tileButton) {
  let box = null;
  for (const c of await form.$$('input[id^="contentItemId-"]').catch(() => [])) {
    if (await c.isVisible().catch(() => false)) { box = c; break; }
  }
  if (!box) return "left";
  // What the box is for, in the form's own word for it.
  const label = (
    await box
      .evaluate((n) => {
        const byFor = n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null;
        return (byFor?.innerText || n.getAttribute("aria-label") || n.closest("label")?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60);
      })
      .catch(() => "")
  ).toLowerCase();
  if (/degree|education/.test(label) && !/licen[cs]|certif/.test(label)) {
    console.log(`    oracle entry: a "${label.slice(0, 30)}" box with no school beside it; left as it is`);
    return "left";
  }

  const words = (t) => String(t).toLowerCase().split(/[^a-z0-9+#]+/).filter((w) => w.length > 2 && !/^(the|and|for|certification|certificate|certified|license|licence|licensed)$/.test(w));
  const source = String(resume ?? "").toLowerCase();
  const named = (structureResume(profile?.resume_text, profile)?.certifications ?? []).map((c) => String(c.name ?? "")).filter(Boolean);
  const current = String(await box.inputValue().catch(() => "")).trim();
  // What it holds already is fine when the resume says it in so many words.
  const held = words(current);
  if (current && held.length > 0 && held.every((w) => source.includes(w))) return "kept";

  // Which of the resume's certifications this entry is: the one whose own
  // words are on the entry's summary. One entry, one certification.
  const about = `${tileText} ${current}`.toLowerCase();
  const mine = named.filter((n) => words(n).length > 0 && words(n).every((w) => about.includes(w)));
  const want = mine.length === 1 ? mine[0] : null;

  let got = null;
  let offered = 0;
  if (want) {
    const keys = words(want);
    for (const q of [want.slice(0, 40), keys.slice(0, 2).join(" "), keys[0]].filter((q, k, all) => q && q.length >= 3 && all.indexOf(q) === k)) {
      got = await oracleLookup(page, form, box, q, (texts) => {
        offered = Math.max(offered, texts.length);
        // The list's entry has to carry every word of the certification's
        // name. Part of it is another certification.
        return texts.findIndex((t) => keys.every((w) => t.toLowerCase().includes(w)));
      });
      if (got) break;
    }
  }
  if (got) {
    console.log(`    oracle certification: chosen from the list as the resume names it${current ? " (replacing what was there)" : ""}`);
    return "chosen";
  }

  // Not on the list, or not one of the resume's: off the application.
  console.log(
    `    oracle certification: ${want ? `the list does not offer it (${offered} item(s) seen)` : `the entry is not one the resume names (${named.length} on the resume)`}` +
      `${current ? "; what it held is not on the resume" : ""}; taking the entry off the application`,
  );
  const press = async (scope, re) => {
    for (const b of await scope.$$("button, a, [role=button]").catch(() => [])) {
      if (!(await b.isVisible().catch(() => false))) continue;
      const t = `${(await b.innerText().catch(() => "")) || ""} ${(await b.getAttribute("aria-label").catch(() => "")) || ""} ${(await b.getAttribute("title").catch(() => "")) || ""}`.replace(/\s+/g, " ").trim();
      const cls = String((await b.getAttribute("class").catch(() => "")) || "");
      // "Remove value for the Country" is the little cross that empties a
      // box, and it is the first button on the form whose name begins with
      // "remove". Looking for a way to delete an entry, this pressed it —
      // and then the one beside the dialling code, and then the delete on
      // the work history that had just been added. Twenty rounds of a
      // country that would not stay chosen were this line.
      if (/remove value|clear value|^clear\b/i.test(t) || /icon-clear|clear-button/i.test(cls)) continue;
      if (!re.test(t) && !(re === REMOVE && /delete|remove|trash/i.test(cls))) continue;
      await b.click({ timeout: 3000 }).catch(() => b.evaluate((n) => n.click()).catch(() => {}));
      return true;
    }
    return false;
  };
  const REMOVE = /^(delete|remove)\b|\b(delete|remove) (entry|item|this)\b/i;
  // Inside the entry that is open, and nowhere else: the part of the page
  // that holds this box together with the entry's own CANCEL or SAVE.
  const entry =
    (await box
      .evaluateHandle((n) => {
        const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        for (let e = n.parentElement, k = 0; e && k < 12; e = e.parentElement, k++) {
          const own = Array.from(e.querySelectorAll("button")).filter(shown).some((b) => /^(cancel|save)$/i.test((b.innerText || "").trim()));
          if (own) return e;
        }
        return null;
      })
      .catch(() => null))?.asElement?.() ?? null;
  let removed = entry ? await press(entry, REMOVE) : false;
  if (!removed) {
    // The delete control is on the closed entry, beside its edit button.
    for (const c of await form.$$("button").catch(() => [])) {
      if (!(await c.isVisible().catch(() => false))) continue;
      if (!/^cancel$/i.test(((await c.innerText().catch(() => "")) || "").trim())) continue;
      await c.click({ timeout: 2500 }).catch(() => {});
      break;
    }
    await page.waitForTimeout(900);
    const tile = tileButton
      ? (await tileButton
          .evaluateHandle((b) => {
            for (let n = b.parentElement, k = 0; n && k < 6; n = n.parentElement, k++) {
              if (n.querySelector('button[class*="delete" i], button[class*="remove" i], button[aria-label*="delete" i], button[aria-label*="remove" i]')) return n;
            }
            return null;
          })
          .catch(() => null))?.asElement?.() ?? null
      : null;
    if (tile) removed = await press(tile, REMOVE);
    if (!removed) {
      // What there was to press, by its own name — the portal's, not the
      // owner's — so the next version knows where the control is.
      const seen = await form
        .evaluate(() => {
          const kinds = new Set();
          for (const x of document.querySelectorAll("button, a[role=button]")) {
            const cls = String(x.className || "").split(/\s+/).filter((c) => /icon|delete|remove|edit|tile|timeline/i.test(c)).slice(0, 2).join(".");
            const name = (x.getAttribute("aria-label") || x.title || "").replace(/\d+/g, "N").replace(/[A-Z][a-z]+ [A-Z][a-z]+.*/, "…").slice(0, 20);
            if (cls) kinds.add(`${cls}|${name}`);
          }
          return [...kinds].slice(0, 14);
        })
        .catch(() => []);
      console.log(`    oracle certification: no way to remove the entry was found; buttons near it ${JSON.stringify(seen).slice(0, 500)}`);
      return "left";
    }
  }
  await page.waitForTimeout(900);
  // "Are you sure?"
  await press(page, /^(yes|delete|remove|ok|confirm)$/i);
  await page.waitForTimeout(1200);
  console.log("    oracle certification: entry removed");
  return "removed";
}

/**
 * The school and the degree on an education entry, each chosen from Oracle's
 * own list. The entry it imports from the resume holds the words but not a
 * choice from the list, and the form refuses it until there is one.
 */
async function oracleEducation(page, form, profile, resume, tileText = "") {
  let done = 0;
  const visible = async (stem) => {
    for (const c of await form.$$(`input[id^="${stem}-"]`).catch(() => [])) {
      if (await c.isVisible().catch(() => false)) return c;
    }
    return null;
  };
  // A visible box by the words of its own label, for the portals that name
  // their boxes some other way.
  const labelled = async (re) => {
    const h = await form
      .evaluateHandle((src) => {
        const want = new RegExp(src, "i");
        const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        for (const l of Array.from(document.querySelectorAll("label")).filter(shown)) {
          if (!want.test((l.innerText || "").replace(/\s+/g, " ").trim())) continue;
          const c = (l.htmlFor && document.getElementById(l.htmlFor)) || l.parentElement?.querySelector("input, [role=combobox]") || l.closest("div")?.parentElement?.querySelector("input, [role=combobox]");
          if (c && shown(c)) return c;
        }
        return null;
      }, re.source)
      .catch(() => null);
    return h?.asElement?.() ?? null;
  };
  const school = (await visible("educationalEstablishmentId")) ?? (await visible("educationalEstablishment")) ?? (await labelled(/^(school|institution|college|university)\b/));
  // WHICH of the owner's schools this entry is. A resume with a bachelor's
  // from one and an associate's from another has two entries here, and each
  // must get its own school and its own degree — the highest degree on the
  // resume is right for one of them and wrong for the other. The entry is
  // matched by what Oracle's reader already put in its boxes; if it cannot
  // be matched and there is more than one school, nothing is chosen.
  const schools = (structureResume(profile?.resume_text, profile)?.education ?? []).filter((e) => e.school);
  // Everything this one entry shows: what is typed in its boxes and what is
  // printed around them, up to the form that holds its SAVE — not the page,
  // which names every school.
  const shownHere = await form
    .evaluate(() => {
      const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const save = Array.from(document.querySelectorAll("button")).filter(shown).filter((b) => /^save$/i.test((b.innerText || "").trim())).pop();
      let box = save?.parentElement ?? null;
      for (let n = 0; n < 8 && box && box.querySelectorAll("input, textarea").length < 1; n++) box = box.parentElement;
      const scope = box ?? document.body;
      const boxes = Array.from(scope.querySelectorAll("input, textarea")).filter(shown);
      return {
        around: box ? scope.innerText ?? "" : "",
        typed: boxes.map((c) => String(c.value ?? "")).join(" \n "),
        boxes: boxes.length,
        filled: boxes.filter((c) => String(c.value ?? "").trim()).length,
      };
    })
    .catch(() => ({ around: "", typed: "", boxes: 0, filled: 0 }));
  // What the entry says in its own words — typed in its boxes, printed on its
  // summary — apart from the labels and lists printed around them.
  const own = `${shownHere.typed} \n ${String(tileText)}`.toLowerCase();
  const inBoxes = `${shownHere.around} \n ${own}`.toLowerCase();
  const keyWords = (t) => String(t).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !/^(university|college|institute|school|state|community|arts|science|studies|bachelor|associate|master)$/.test(w));
  // Exactly one school may answer to a test; two answering is no answer.
  const only = (test) => {
    const hits = schools.filter(test);
    return hits.length === 1 ? hits[0] : null;
  };
  const levelWord = { doctorate: /doctor|ph\.?\s?d/i, master: /master/i, bachelor: /bachelor/i, associate: /associate/i, highschool: /high school|ged/i };
  const found = (words) => words.filter((w) => inBoxes.includes(w)).length;
  const yearsOf = (e) => String(e.dates ?? "").match(/(19|20)\d{2}/g) ?? [];
  let entry =
    only((e) => keyWords(e.school).length > 0 && keyWords(e.school).every((w) => inBoxes.includes(w))) ??
    only((e) => keyWords(e.degree).length > 0 && keyWords(e.degree).every((w) => inBoxes.includes(w))) ??
    // "Bachelor of Arts" typed in the degree box says which of the two it is.
    only((e) => levelWord[highestDegree(e.degree)]?.test(inBoxes)) ??
    // The years it was attended, where the two schools' years differ.
    only((e) => {
      const years = yearsOf(e);
      return years.length > 0 && years.every((y) => inBoxes.includes(y));
    }) ??
    // Not every word of a school's line is on the entry — the resume's line
    // may carry a town or a campus the entry dropped. The school with clearly
    // the most of its own words here is the one; a tie is no answer.
    (() => {
      const ranked = schools
        .map((e) => [found([...new Set([...keyWords(e.school), ...keyWords(e.degree), ...yearsOf(e)])]), e])
        .sort((a, b) => b[0] - a[0]);
      return ranked.length > 1 && ranked[0][0] > 0 && ranked[0][0] > ranked[1][0] ? ranked[0][1] : null;
    })() ??
    (schools.length === 1 ? schools[0] : null);
  // Failing all of that, the entry may still say its own level in so many
  // words — "Associate of Science" on its summary. Then the degree asked for
  // is the one the entry itself names, whichever school it belongs to, and
  // the school is left exactly as the employer's reader set it.
  const stated = Object.entries(levelWord).filter(([, re]) => re.test(own)).map(([k]) => k);
  const ownLevel = !entry && schools.length > 1 && stated.length === 1 ? stated[0] : null;
  if (ownLevel) console.log("    oracle education: the entry names its own level; its degree is chosen from that and its school is left as it is");
  // And where even that fails, the owner's rule: an entry with an empty
  // school box that could be either school is filled in whole as the school
  // of the higher degree ("if it will only take one, the bachelor's"). An
  // entry already naming a school that could not be recognised is still left
  // alone: a degree is never put beside a school it may not belong to.
  //
  // An entry with no school box at all is not handled here. AutoZone's were
  // taken for education entries that held only a degree, and given degrees —
  // and they were licence entries, whose list of "Licensed Bachelor Social
  // Worker" and the like answered to the word "bachelor". Those belong to
  // oracleCertificate, which chooses only what the resume itself names.
  const rank = (e) => {
    const at = DEGREES.findIndex(([name]) => name === highestDegree(e.degree));
    return at < 0 ? 99 : at;
  };
  const byLevel = schools.filter((e) => rank(e) < 99).sort((a, b) => rank(a) - rank(b));
  if (!school) {
    console.log("    oracle education: this entry has no school box; it is not treated as education");
    return 0;
  }
  if (!entry && !ownLevel && schools.length > 1 && byLevel.length) {
    if (!String(await school.inputValue().catch(() => "")).trim()) {
      entry = byLevel[0];
      console.log("    oracle education: an empty entry that could be either school is filled in as the school of the higher degree");
    }
  }
  if (schools.length > 1 && !entry && !ownLevel) {
    // How near each school came, in counts only — never the words.
    const near = schools.map(
      (e) =>
        `${found(keyWords(e.school))}/${keyWords(e.school).length} name word(s), ${found(keyWords(e.degree))}/${keyWords(e.degree).length} degree word(s), ` +
        `${found(yearsOf(e))}/${yearsOf(e).length} year(s), level ${highestDegree(e.degree) ? "known" : "not known"}`,
    );
    console.log(
      `    oracle education: how near each school came ${JSON.stringify(near)}; the entry shows ${shownHere.filled} of ${shownHere.boxes} box(es) filled, ` +
        `${stated.length} level word(s), ${/(19|20)\d{2}/.test(own) ? "a year" : "no year"}`,
    );
    console.log(
      `    oracle education: this entry could not be matched to one of the ${schools.length} schools on the resume; left as it is ` +
        `(its summary: ${String(tileText).trim() ? `${String(tileText).trim().split(/\s+/).length} word(s)` : "none read"})`,
    );
    return 0;
  }
  const name = String(entry?.school ?? profile?.school ?? parseSchoolFromResume(resume) ?? "").trim();
  if (school && name && !ownLevel) {
    const low = name.toLowerCase();
    const words = low.split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !/^(university|college|institute|school|state)$/.test(w));
    // Its own name on the list — asked for in full, then by fewer of its
    // words, since a list that holds "Rutgers University" answers nothing to
    // "Rutgers University, New Brunswick" — and failing that, the list's own
    // entry for a school it does not hold.
    const match = (texts) => {
      const exact = texts.findIndex((t) => t.toLowerCase() === low);
      if (exact >= 0) return exact;
      return texts.findIndex((t) => t.toLowerCase().includes(low) || (words.length > 0 && words.every((w) => t.toLowerCase().includes(w))));
    };
    const asks = [name.slice(0, 40), name.split(/[,(|–—-]/)[0].trim().slice(0, 40), words.slice(0, 2).join(" "), words[0]]
      .filter((q, k, all) => q && q.length >= 4 && all.indexOf(q) === k);
    let got = null;
    let offered = 0;
    for (const q of asks) {
      got = await oracleLookup(page, form, school, q, (texts) => { offered = Math.max(offered, texts.length); return match(texts); });
      if (got) break;
    }
    for (const q of got ? [] : ["Other", "Not Listed", "Unlisted", "Not Found"]) {
      got = await oracleLookup(page, form, school, q, (texts) => { offered = Math.max(offered, texts.length); return texts.findIndex((t) => /^(other|not listed|unlisted|school not|not found|not on)/i.test(t)); });
      if (got) break;
    }
    if (!got) console.log(`    oracle education: the school list offered at most ${offered} item(s) for ${asks.length} wording(s) of the name`);
    console.log(`    oracle education: school ${got ? (/^(other|not |unlisted|school not)/i.test(got) ? "not on the list; chose the list's own entry for that" : "chosen from the list") : "could not be chosen"}`);
    if (got) done++;
  }
  let degree = (await visible("contentItemId")) ?? (await visible("degree")) ?? (await labelled(/^degree\b/));
  // The label's neighbour is not the label's box: the first try at this
  // found the box for the subject studied and typed a degree into it.
  if (degree) {
    const id = String((await degree.getAttribute("id").catch(() => "")) ?? "");
    if (/^(major|educationalEstablishment|minor|gpa|startDate|endDate|city|country)/i.test(id)) degree = null;
  }
  if (!degree) {
    // Asked for and not found: what stands beside the word, by shape.
    const near = await form
      .evaluate(() => {
        const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const out = [];
        for (const l of Array.from(document.querySelectorAll("label, span, div")).filter(shown)) {
          if (!/^degree\b/i.test((l.innerText || "").trim()) || (l.innerText || "").length > 30) continue;
          const row = l.closest('[class*="row" i], [class*="field" i]') ?? l.parentElement;
          out.push(Array.from((row?.parentElement ?? row)?.querySelectorAll("input, button, select, [role], [class*='select' i]") ?? []).slice(0, 10).map((c) => `${c.tagName}${c.getAttribute("role") ? `[${c.getAttribute("role")}]` : ""}:${String(c.id || c.className || "").replace(/\d+/g, "N").slice(0, 30)}`));
          if (out.length >= 2) break;
        }
        return out;
      })
      .catch(() => null);
    console.log(`    oracle education: no degree box was found; beside the word "Degree": ${JSON.stringify(near).slice(0, 400)}`);
    // Everything the open entry is made of, by kind and by its own label.
    const made = await form
      .evaluate(() => {
        const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const save = Array.from(document.querySelectorAll("button")).filter(shown).filter((b) => /^save$/i.test((b.innerText || "").trim())).pop();
        let box = save?.parentElement ?? null;
        for (let n = 0; n < 12 && box && !/degree/i.test(box.innerText || ""); n++) box = box.parentElement;
        if (!box) return null;
        return Array.from(box.querySelectorAll("input, select, textarea, button, [role=combobox], [role=listbox], [role=radio], label"))
          .filter(shown)
          .slice(0, 46)
          .map((c) => `${c.tagName}${c.getAttribute("role") ? `[${c.getAttribute("role")}]` : ""}${c.getAttribute("type") ? `:${c.getAttribute("type")}` : ""}#${String(c.id || "").replace(/\d+/g, "N").slice(0, 26)}.${(typeof c.className === "string" ? c.className : "").trim().split(/\s+/)[0].slice(0, 26)}${c.tagName === "LABEL" || c.tagName === "BUTTON" ? `"${(c.innerText || "").replace(/\s+/g, " ").trim().slice(0, 22)}"` : ""}`);
      })
      .catch(() => null);
    console.log(`    oracle education: the open entry is made of ${JSON.stringify(made).slice(0, 1500)}`);
    // Some portals offer the degree as a row of buttons under the word, one
    // to be pressed: "Associate's Degree", "Bachelor's Degree (16 years)".
    const want = ownLevel ?? (entry ? highestDegree(entry.degree) ?? highestDegree(resume) : highestDegree(resume));
    const re = want ? DEGREE_OPTION[want] : null;
    if (re) {
      const pills = [];
      for (const b of await form.$$("button[role=radio]").catch(() => [])) {
        if (!(await b.isVisible().catch(() => false))) continue;
        const underDegree = await b
          .evaluate((n) => {
            const row = n.closest(".input-row") ?? n.parentElement?.parentElement;
            const label = row?.querySelector("label, legend");
            return /^degree\b/i.test((label?.innerText ?? "").trim());
          })
          .catch(() => false);
        if (!underDegree) continue;
        pills.push({ el: b, text: ((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim() });
      }
      const pick = pills.find((x) => re.test(x.text) && !/post[- ]?(graduate|bachelor|bacc)|some college|no degree|not complete|incomplete|non-degree/i.test(x.text));
      if (pick) {
        const on = async () => (await pick.el.getAttribute("aria-checked").catch(() => null)) === "true";
        if (!(await on())) {
          await pick.el.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => {});
          await pick.el.click({ timeout: 3000 }).catch(() => pick.el.click({ timeout: 3000, force: true }).catch(() => {}));
          await page.waitForTimeout(500);
        }
        const took = await on();
        console.log(`    oracle education: ${want} degree pressed among ${pills.length} button(s)${took ? "" : " (did not take)"}`);
        if (took) done++;
      } else {
        console.log(`    oracle education: no ${want} button among ${pills.length} under the word "Degree"`);
      }
    }
  }
  // This entry's own degree where it was matched; the resume's highest only
  // when there is a single school.
  const level = ownLevel ?? (entry ? highestDegree(entry.degree) ?? highestDegree(resume) : highestDegree(resume));
  if (degree && level) {
    // Each employer words its list its own way: "Bachelor's Degree",
    // "Bachelors", "BA/BS", "4 Year Degree", "College Degree".
    const WORDING = {
      doctorate: { ask: ["Doctor", "PhD", "JD"], re: /doctor|ph\.?\s?d|juris|\bj\.?d\b|\bm\.?d\b/i },
      master: { ask: ["Master", "MBA", "MS", "Graduate"], re: /master|\bmba\b|\bm\.?[as]\.?\b|graduate degree/i },
      bachelor: { ask: ["Bachelor", "BA", "BS", "4", "College", "Undergrad"], re: /bachelor|\bb\.?[as]\.?\b|4[- ]?year|four[- ]year|undergraduate|college degree|university degree/i },
      associate: { ask: ["Associate", "AA", "AS", "2", "Community"], re: /associate|\ba\.?[as]\.?\b|2[- ]?year|two[- ]year|community college/i },
      highschool: { ask: ["High School", "GED", "Diploma", "Secondary"], re: /high school|\bged\b|secondary|diploma/i },
    }[level];
    let got = null;
    let offered = [];
    for (const q of WORDING.ask) {
      got = await oracleLookup(page, form, degree, q, (texts) => {
        if (texts.length > offered.length) offered = texts;
        // The plainest wording of the level: "Bachelor's Degree" before
        // "Bachelor of Science in Nursing". Never a higher level's "post-".
        let best = -1;
        texts.forEach((t, k) => {
          if (!WORDING.re.test(t) || /post[- ]?(graduate|bachelor|bacc)|some college|no degree|not complete|incomplete/i.test(t)) return;
          // A licence or a certificate with the level's word in its name is
          // not the degree: "Licensed Bachelor Social Worker".
          if (/licen[cs]|certif|registered|social work|\bnurs/i.test(t)) return;
          if (best < 0 || t.length < texts[best].length) best = k;
        });
        return best;
      });
      if (got) break;
    }
    // The list's own words are the employer's, not the owner's, so they can
    // be shown: this is how the next wording gets learned.
    if (!got) console.log(`    oracle education: no ${level} wording matched; the list offered ${JSON.stringify(offered.slice(0, 12).map((t) => t.slice(0, 30)))}`);
    console.log(`    oracle education: ${level} degree ${got ? `chosen ("${got.slice(0, 28)}")` : "could not be chosen"}`);
    if (got) done++;
  }
  return done;
}

/**
 * Walk Oracle's issue list after a refused submit and put right what can be.
 *
 * With `onlyReport`, nothing is changed: it says where each issue is, by the
 * kind of control and the form's own label, never by what a box holds.
 */
async function oracleRepair(page, form, profile, job, onlyReport = false, lookupSaved = () => null) {
  let fixed = 0;
  let eduDone = false;
  const comboTried = new Set();
  const gaveUp = new Set();
  const issueWords = [];
  let shapesShown = 0;
  const report = [];
  const resume = String(job?.tailored_resume || profile?.resume_text || "");
  for (let k = 0; k < 14; k++) {
    const next = await form.$('button:has-text("Next Issue"), a:has-text("Next Issue")').catch(() => null);
    if (!next) break;
    await next.click({ timeout: 2500 }).catch(() => {});
    await page.waitForTimeout(700);
    // The issue this stop is about, in the form's own words.
    {
      const msg = await form
        .evaluate(() => {
          for (const e of Array.from(document.querySelectorAll("div, span, p"))) {
            const t = (e.innerText || "").replace(/\s+/g, " ").trim();
            if (t.length < 160 && /\(\d+ out of \d+ issues?\)\s*$/.test(t) && !/^\(/.test(t)) return t;
          }
          return "";
        })
        .catch(() => "");
      if (msg && !issueWords.includes(msg)) issueWords.push(msg);
    }
    const at = await form.evaluateHandle(() => document.activeElement).catch(() => null);
    const el = at?.asElement?.();
    if (!el) continue;
    const about = await el
      .evaluate((a) => {
        const row = a.closest(".input-row") ?? a.parentElement;
        return {
          role: a.getAttribute("role"),
          cls: typeof a.className === "string" ? a.className.trim().split(/\s+/)[0].slice(0, 44) : "",
          id: String(a.id || "").replace(/\d+/g, "N").slice(0, 30),
          label: (row?.querySelector("label, legend")?.innerText ?? "").replace(/\s+/g, " ").replace(/\*\s*$/, "").trim(),
          inGroup: !!a.closest("[role=radiogroup]"),
          // Which part of the form this is in: the nearest heading above it.
          under: (() => {
            for (let n = a.parentElement, k = 0; n && k < 14; n = n.parentElement, k++) {
              const h = n.querySelector(":scope > h2, :scope > h3, :scope > h4, :scope > legend, :scope > header h2, :scope > header h3, :scope > div > h2, :scope > div > h3");
              const t = (h?.innerText ?? "").replace(/\s+/g, " ").trim();
              if (t) return t.slice(0, 30);
            }
            return "";
          })(),
          state: `${String(a.value ?? "").length} char(s), ${a.getAttribute("aria-invalid") === "true" ? "marked" : "not marked"}`,
        };
      })
      .catch(() => null);
    if (!about) continue;
    report.push(`${about.role ?? "button"}:${about.cls}:${about.id}:${about.label.slice(0, 44)}${about.under ? ` [under "${about.under}"]` : ""}${about.role === "combobox" ? ` (${about.state})` : ""}`);
    if (onlyReport) continue;

    // A question: two or more pills, none chosen.
    if (about.role === "radio" && about.inGroup && about.label) {
      const l = about.label.toLowerCase();
      if (/^(title|prefix|salutation|suffix)\b/.test(l)) continue;
      const group = await el.evaluateHandle((a) => a.closest("[role=radiogroup]")).catch(() => null);
      const pills = (await group?.asElement?.()?.$$("[role=radio]").catch(() => [])) ?? [];
      let chosenAlready = false;
      const picks = [];
      for (const b of pills) {
        if ((await b.getAttribute("aria-checked").catch(() => null)) === "true") chosenAlready = true;
        picks.push({ el: b, text: ((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim() });
      }
      if (chosenAlready || !picks.length) continue;
      const want = answerQuestion(l, profile) ?? lookupSaved(l) ?? lastResort(l, profile, job);
      let chosen = want === null || want === undefined || want === "" ? null : bestOption(picks, want, l);
      // How much travel, offered as percentages with nothing on file: the
      // least on offer, which promises nothing the owner has not agreed to.
      if (!chosen && /travel/.test(l) && picks.every((x) => /^\d{1,3}\s*%$/.test(x.text))) {
        chosen = [...picks].sort((x, y) => parseInt(x.text, 10) - parseInt(y.text, 10))[0];
        console.log(`    oracle question "${about.label.slice(0, 50)}": nothing on file, so the least travel on offer`);
      }
      if (!chosen) {
        // The same question met again: the list has been walked once round
        // and nothing here can answer it. Fourteen turns said so fourteen times.
        const sig = `${about.role}:${about.label}`;
        if (gaveUp.has(sig)) break;
        gaveUp.add(sig);
        console.log(`    oracle question "${about.label.slice(0, 70)}" ${want === null || want === undefined || want === "" ? "has no answer on file" : `wanted ${JSON.stringify(String(want).slice(0, 20))}, which none of its options says`}; offered ${JSON.stringify(picks.map((x) => x.text).slice(0, 5))}`);
        continue;
      }
      await chosen.el.click({ timeout: 3000 }).catch(() => chosen.el.click({ timeout: 3000, force: true }).catch(() => {}));
      await page.waitForTimeout(400);
      const on = (await chosen.el.getAttribute("aria-checked").catch(() => null)) === "true";
      console.log(`    oracle question "${about.label.slice(0, 50)}" -> "${chosen.text.slice(0, 20)}"${on ? "" : " (did not take)"}`);
      if (on) fixed++;
      continue;
    }

    // The country, or the dialling code beside the phone number, that the
    // form stops at: typed and not chosen, or never set. Chosen from the
    // portal's own list here, whatever that list is built from.
    if (about.role === "combobox" && /^(country|phone number)$/i.test(about.label) && !comboTried.has(about.id)) {
      comboTried.add(about.id);
      const code = /phone/i.test(about.label);
      // The walk stops at every box in a section that has an issue, right
      // or wrong. A country that holds a value the form does not mark is
      // right — and choosing it again redraws the address under it, empty.
      {
        // Marked by the form, or nothing: a run in which the form marked
        // neither had both chosen again all the same, and the phone number
        // that had been accepted was refused afterwards.
        const marked = (await el.getAttribute("aria-invalid").catch(() => null)) === "true";
        if (!marked) continue;
      }
      {
        // Chosen the one way that is known to register, and checked.
        const ok = await oracleChoose(
          page, form, el, "United States",
          code ? /united states(?!.*(minor|virgin|outlying))|^\+?1$/ : /^united states( of america)?$/,
          code ? "dialling code, at the form's request" : "country, at the form's request",
        );
        if (ok) fixed++;
        if (ok && !code) await oracleAddress(page, form, profile);
        continue;
      }
      const listId = String((await el.getAttribute("aria-controls").catch(() => null)) ?? "").replace(/["\\]/g, "");
      const rows = async () =>
        listId
          ? await form.$$(`[id="${listId}"] .cx-select__list-item:not(.cx-select__list-item--loading), [id="${listId}"] [role=option], [id="${listId}"] li, [id="${listId}"] [role=gridcell]`).catch(() => [])
          : [];
      let took = false;
      let seen = 0;
      for (const typed of ["United States", "United", "US"]) {
        await el.click({ timeout: 3000 }).catch(() => {});
        await el.fill("", { timeout: 3000 }).catch(() => {});
        await el.type(typed, { delay: 80 }).catch(() => {});
        const list = (await until(async () => { const l = await rows(); return l.length ? l : null; }, 7000, 400)) ?? [];
        seen = Math.max(seen, list.length);
        for (const it of list.slice(0, 20)) {
          const t = ((await it.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim().toLowerCase();
          if (code ? (/united states/.test(t) && !/minor|virgin|outlying/.test(t)) || /^\+?1$/.test(t) : /^united states( of america)?$/.test(t)) {
            await it.click({ timeout: 3000 }).catch(() => it.click({ timeout: 3000, force: true }).catch(() => {}));
            took = true;
            break;
          }
        }
        if (took) break;
      }
      if (!took && listId === "") {
        // No list of its own to read: take the first suggestion by key.
        await page.keyboard.press("ArrowDown").catch(() => {});
        await page.keyboard.press("Enter").catch(() => {});
      }
      await page.waitForTimeout(code ? 800 : 3000);
      const bad = (await el.getAttribute("aria-invalid").catch(() => null)) === "true";
      console.log(`    oracle ${code ? "dialling code" : "country"}: ${took ? "chosen from the list" : `not chosen (the list showed ${seen} row(s)${listId ? "" : ", and names no list"})`}; the form ${bad ? "still marks it" : "does not mark it"}`);
      // Choosing the address's country redraws the address under it, empty,
      // and a run that did not fill it again ended with nine issues where
      // there had been five. The phone number is safe from this now: ten
      // digits the form accepts are left as they are.
      if (took && !code) await oracleAddress(page, form, profile);
      if (took && !bad) fixed++;
      continue;
    }

    // Gender, veteran status and the like, asked as a list the form insists
    // on. The owner's saved answer where there is one; where there is none,
    // the list's own way of declining — never a guess at the answer.
    if (about.role === "combobox" && /^(gender|sex|veteran|disability|race|ethnic)/i.test(about.label) && !comboTried.has(about.id)) {
      comboTried.add(about.id);
      const l = about.label.toLowerCase();
      const saved = String(answerQuestion(l, profile) ?? lookupSaved(l) ?? "").trim();
      // Nothing on file and no standing choice: left for the person (intel.mjs).
      if (!saved && !DECLINE_BY_DEFAULT) continue;
      const esc = (t) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // With standing choices in force, an answer on file that itself declines is the list's own way of declining, however it words it.
      const theirDecline = !DECLINE_BY_DEFAULT && declinesToSay(saved);
      const want = saved && !theirDecline
        ? new RegExp(`^${esc(saved)}\\b`)
        : /prefer not|decline|don'?t wish|do not wish|choose not|not to answer|rather not|not disclose|not specified|undisclosed/;
      const ok = await oracleChoose(page, form, el, saved && !theirDecline ? saved.slice(0, 10) : "", want, `self-identification (${saved ? "the saved answer" : "nothing is saved, so declining"})`);
      if (ok) fixed++;
      continue;
    }

    // "You need to add at least 1 Work History item." The portal's reading
    // of the resume failed and left the section empty; the most recent job
    // is entered by hand, from the resume, through the section's own button.
    if (/^profileItemsAddButton/.test(about.id) && !comboTried.has("work-history")) {
      comboTried.add("work-history");
      const role = latestRoleFrom(job, profile);
      if (!role?.company || !role?.title) {
        console.log("    oracle work history: the section is empty and the resume gives no employer and title to enter");
        continue;
      }
      await el.click({ timeout: 3000 }).catch(() => el.evaluate((b) => b.click()).catch(() => {}));
      await page.waitForTimeout(2500);
      const put = async (stem, value) => {
        for (const c of await form.$$(`input[id^="${stem}-"], textarea[id^="${stem}-"]`).catch(() => [])) {
          if (!(await c.isVisible().catch(() => false))) continue;
          await c.fill(String(value).slice(0, 80), { timeout: 3000 }).catch(() => {});
          await page.keyboard.press("Tab").catch(() => {});
          return true;
        }
        return false;
      };
      const did = { employer: await put("employerName", role.company), title: await put("jobTitle", role.title) };
      // What else the new entry asks for, by the names of its boxes.
      const asks = await form
        .evaluate(() => {
          const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          // The entry is whatever holds the employer's box and a SAVE of its
          // own: found from the box outwards, so that it is the entry and not
          // the whole application that is described.
          const anchor = Array.from(document.querySelectorAll('input[id^="employerName-"], input[id^="jobTitle-"]')).filter(shown).pop();
          let box = anchor?.parentElement ?? null;
          for (let n = 0; n < 12 && box && !Array.from(box.querySelectorAll("button")).some((b) => shown(b) && /^save$/i.test((b.innerText || "").trim())); n++) box = box.parentElement;
          if (!box) return ["no entry was opened"];
          return Array.from(box.querySelectorAll("input, select, textarea, button[role=radio], [role=combobox]"))
            .filter(shown)
            .slice(0, 30)
            .map((c) => `${c.tagName}${c.getAttribute("role") ? `[${c.getAttribute("role")}]` : ""}${c.getAttribute("type") ? `:${c.getAttribute("type")}` : ""}#${String(c.id || "").replace(/\d+/g, "N").slice(0, 28)}${c.required || c.getAttribute("aria-required") === "true" ? "*" : ""}${String(c.value ?? "").trim() ? "=set" : ""}`);
        })
        .catch(() => []);
      // The dates, where the entry has boxes for them that take a month and year.
      const mm = (name) => { const k = MONTHS.findIndex((x) => x.toLowerCase() === String(name ?? "").toLowerCase()); return k >= 0 ? String(k + 1).padStart(2, "0") : "01"; };
      if (role.start_year) {
        for (const c of await form.$$('input[id^="startDate"]').catch(() => [])) {
          if (!(await c.isVisible().catch(() => false))) continue;
          const ph = String((await c.getAttribute("placeholder").catch(() => "")) ?? "").toLowerCase();
          const text = /yyyy.?mm/.test(ph) ? `${role.start_year}-${mm(role.start_month)}` : /mm.?dd.?yy/.test(ph) ? `${mm(role.start_month)}/01/${role.start_year}` : `${mm(role.start_month)}/${role.start_year}`;
          await c.fill(text, { timeout: 3000 }).catch(() => {});
          await page.keyboard.press("Tab").catch(() => {});
          break;
        }
      }
      // This portal asks for the month and the year apart, each from a list
      // of its own. Only what the resume gives is chosen: a year with no
      // month stays a year with no month.
      const pickDate = async (stem, typed, re, what) => {
        if (!typed) return false;
        for (const c of await form.$$(`input[id^="${stem}-"]`).catch(() => [])) {
          if (!(await c.isVisible().catch(() => false))) continue;
          return await oracleChoose(page, form, c, typed, re, what);
        }
        return false;
      };
      const monthRe = (m) => new RegExp(`^${String(m).toLowerCase().slice(0, 3)}`);
      did.start = [
        await pickDate("month-startDate", role.start_month, monthRe(role.start_month), "work entry, month started"),
        await pickDate("year-startDate", role.start_year, new RegExp(`^${role.start_year}$`), "work entry, year started"),
      ];
      // "The End Date field is required." — of a job the resume says is the
      // present one, on a form with no box to say so. The honest end date of
      // a job still held is this month: it says the job has run up to now
      // and claims nothing about its having ended. A job that did end gets
      // the end the resume gives it.
      {
        const now = new Date();
        const held = role.current || !role.end_year;
        const endMonth = held ? MONTHS[now.getMonth()] : role.end_month;
        const endYear = held ? String(now.getFullYear()) : String(role.end_year);
        did.end = [
          await pickDate("month-endDate", endMonth, monthRe(endMonth), "work entry, month ended"),
          await pickDate("year-endDate", endYear, new RegExp(`^${endYear}$`), "work entry, year ended"),
        ];
        if (held) console.log("    oracle work history: the job is the present one and the form insists on an end date; this month is given");
      }
      // The button that keeps a new entry is not always called SAVE. It is
      // the entry's own: found from the employer's box outwards, and pressed
      // by whatever name it goes under — and the names of every button the
      // entry has are printed, so that an unexpected one is seen once and
      // not guessed at.
      let saved = await oracleSave(page, form);
      let buttons = [];
      if (!saved) {
        const anchor = await (async () => {
          for (const c of await form.$$('input[id^="employerName-"]').catch(() => [])) if (await c.isVisible().catch(() => false)) return c;
          return null;
        })();
        const pressed = anchor
          ? await anchor
              .evaluate((n) => {
                const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
                const words = (b) => (b.innerText || b.getAttribute("aria-label") || b.getAttribute("title") || "").replace(/\s+/g, " ").trim();
                const KEEP = /^(save|add|done|ok|apply|confirm|save and close|add work history|add experience|add item)$/i;
                let box = n.parentElement;
                let all = [];
                for (let k = 0; k < 14 && box; k++, box = box.parentElement) {
                  all = Array.from(box.querySelectorAll("button, [role=button], a.button")).filter(shown);
                  const keep = all.find((b) => KEEP.test(words(b)));
                  if (keep) {
                    keep.scrollIntoView({ block: "center" });
                    // Marked, and pressed from outside with a real press of
                    // the mouse: pressed from in here, "ADD EXPERIENCE" took
                    // the press and kept nothing.
                    keep.setAttribute("data-applypilot-keep", "1");
                    return { pressed: words(keep).slice(0, 24), names: all.map((b) => words(b).slice(0, 24)).filter(Boolean).slice(0, 12) };
                  }
                  // Far enough out to be the whole page, and still no button of
                  // the entry's own. (Eight was the limit here, and an entry
                  // with both its dates chosen has ten buttons before the one
                  // that keeps it.)
                  if (all.length >= 40) break;
                }
                return { pressed: null, names: all.map((b) => words(b).slice(0, 24)).filter(Boolean).slice(0, 12) };
              })
              .catch(() => null)
          : null;
        buttons = pressed?.names ?? [];
        if (pressed?.pressed) {
          // Away from the last box first, so that what was typed in it has
          // been taken before the entry is kept.
          await page.keyboard.press("Tab").catch(() => {});
          await page.waitForTimeout(600);
          const keep = await form.$('[data-applypilot-keep="1"]').catch(() => null);
          if (keep) {
            await keep.scrollIntoViewIfNeeded({ timeout: 2500 }).catch(() => {});
            await keep.click({ timeout: 4000 }).catch(() => keep.click({ timeout: 4000, force: true }).catch(() => {}));
            await keep.evaluate((n) => n.removeAttribute("data-applypilot-keep")).catch(() => {});
          }
          await page.waitForTimeout(3500);
          // What the entry says about itself if it is still open.
          const says = await form
            .evaluate(() => {
              const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
              const anchor = Array.from(document.querySelectorAll('input[id^="employerName-"]')).filter(shown).pop();
              if (!anchor) return null;
              let box = anchor.parentElement;
              for (let k = 0; k < 12 && box && !/add experience|save/i.test(box.innerText || ""); k++) box = box.parentElement;
              const out = [];
              for (const e of Array.from((box ?? document).querySelectorAll('[class*="validation" i], [class*="error" i], [role=alert], [aria-invalid="true"]')).filter(shown)) {
                const t = ((e.innerText || "") || `${e.tagName}#${String(e.id || "").replace(/\d+/g, "N")}`).replace(/\s+/g, " ").trim();
                if (t && t.length < 120 && !out.includes(t)) out.push(t);
                if (out.length >= 6) break;
              }
              return out;
            })
            .catch(() => null);
          if (says) console.log(`    oracle work history: the entry is still open and says ${JSON.stringify(says)}`);
          // Kept, when the employer's box is no longer on the screen.
          let still = false;
          for (const c of await form.$$('input[id^="employerName-"]').catch(() => [])) if (await c.isVisible().catch(() => false)) still = true;
          saved = !still;
          did.pressed = pressed.pressed;
        }
      }
      console.log(`    oracle work history: the most recent job entered by hand ${JSON.stringify(did)}; ${saved ? "saved" : "not saved"}${buttons.length ? `; its buttons: ${JSON.stringify(buttons)}` : ""}`);
      if (!saved) console.log(`    oracle work history: the entry is made of ${JSON.stringify(asks).slice(0, 700)}`);
      if (saved) fixed++;
      continue;
    }

    // A question answered in words, left empty. "Please list the names,
    // relationship and work location of relatives working here" has one
    // truthful answer for someone who has said they have none.
    if (!about.role && about.label && !/edit/i.test(about.cls)) {
      const tag = await el.evaluate((a) => `${a.tagName}:${a.getAttribute("type") ?? ""}`).catch(() => "");
      if (/^(TEXTAREA:|INPUT:(text)?$)/.test(tag) && !String(await el.inputValue().catch(() => "x")).trim()) {
        const l = about.label.toLowerCase();
        let say = null;
        if (/relative|family member|related to/.test(l) && /list|name|describe|explain|specify|provide/.test(l)) say = "None";
        else say = lookupSaved(l);
        if (say) {
          await el.fill(String(say).slice(0, 400), { timeout: 3000 }).catch(() => {});
          await page.keyboard.press("Tab").catch(() => {});
          console.log(`    oracle question in words "${about.label.slice(0, 40)}" answered`);
          fixed++;
        } else {
          console.log(`    oracle question in words "${about.label.slice(0, 60)}" has no answer on file`);
        }
        continue;
      }
    }

    // The school or degree box of an education entry that is already open.
    if (/^(educationalEstablishmentId|contentItemId)-N$/.test(about.id)) {
      if (!eduDone) {
        eduDone = true;
        const n = await oracleEducation(page, form, profile, resume);
        if (n && (await oracleSave(page, form))) fixed += n;
      }
      continue;
    }

    // An entry imported from the resume, opened by its edit button.
    if (/edit/i.test(about.cls)) {
      // What the entry says about itself while it is still closed — "Bachelor
      // of Arts, Rutgers University" — which is the plainest way to tell one
      // school's entry from another's. Read now, because the summary gives
      // way to the form once the entry is opened. Never printed.
      const tileText = await el
        .evaluate((b) => {
          for (let n = b.parentElement, k = 0; n && k < 7; n = n.parentElement, k++) {
            const t = (n.innerText || "").replace(/\s+/g, " ").trim();
            if (t.length > 20) return t.slice(0, 600);
          }
          return "";
        })
        .catch(() => "");
      await el.click({ timeout: 3000 }).catch(() => el.evaluate((b) => b.click()).catch(() => {}));
      await page.waitForTimeout(2200);
      // Which boxes this entry's own form marks, by what they are.
      const need = await form
        .evaluate(() => {
          const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const save = Array.from(document.querySelectorAll("button")).filter(shown).find((b) => /^save$/i.test((b.innerText || "").trim()));
          let box = save?.parentElement ?? null;
          for (let n = 0; n < 8 && box && box.querySelectorAll("input, textarea").length < 2; n++) box = box.parentElement;
          const scope = box ?? document;
          return Array.from(scope.querySelectorAll("input, select, textarea"))
            .filter(shown)
            .filter((c) => ((c.required || c.getAttribute("aria-required") === "true") && !String(c.value ?? "").trim()) || c.getAttribute("aria-invalid") === "true")
            .map((c) => `${String(c.id || c.getAttribute("name") || c.tagName).replace(/\d+/g, "N").slice(0, 34)}${c.getAttribute("aria-invalid") === "true" ? "!" : ""}`)
            .slice(0, 10);
        })
        .catch(() => []);
      console.log(`    oracle entry needs ${JSON.stringify(need)}`);

      let done = false;
      // An entry with a school box is education. One with the list box and
      // no school is a licence or certification, and is looked at whether or
      // not the form marks it: an entry that holds something the resume does
      // not name has to be put right even though the form is content.
      const shownBox = async (stem) => {
        for (const c of await form.$$(`input[id^="${stem}-"]`).catch(() => [])) {
          if (await c.isVisible().catch(() => false)) return c;
        }
        return null;
      };
      const hasSchool = !!((await shownBox("educationalEstablishmentId")) ?? (await shownBox("educationalEstablishment")));
      // "The Degree field is required", said beside an entry whose own boxes
      // are marked with nothing.
      const wantsDegree = hasSchool && (await form.evaluate(() => /degree field is required/i.test(document.body.innerText || "")).catch(() => false));
      const hasList = !!(await shownBox("contentItemId"));
      if (hasList && !hasSchool) {
        const did = await oracleCertificate(page, form, profile, resume, tileText, el);
        if (did === "chosen") {
          done = await oracleSave(page, form);
          console.log(`    oracle certification entry: ${done ? "saved" : "not saved"}`);
        } else if (did === "removed") {
          fixed++;
          continue;
        }
      } else if (wantsDegree || need.some((n) => /^(educationalEstablishment|contentItemId|degree)/i.test(n))) {
        const n = await oracleEducation(page, form, profile, resume, tileText);
        if (n) {
          done = await oracleSave(page, form);
          console.log(`    oracle education entry: ${done ? "saved" : "not saved"}`);
          eduDone = true;
        }
      } else if (!need.length && shapesShown < 2) {
        // The form stopped here and marks nothing. What the entry is made
        // of, by shape, so that the reason can be found.
        shapesShown++;
        const shape = await form
          .evaluate(() => {
            const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const save = Array.from(document.querySelectorAll("button")).filter(shown).find((b) => /^save$/i.test((b.innerText || "").trim()));
            let box = save?.parentElement ?? null;
            for (let n = 0; n < 8 && box && box.querySelectorAll("input, textarea, select").length < 2; n++) box = box.parentElement;
            const scope = box ?? document;
            return {
              boxes: Array.from(scope.querySelectorAll("input, select, textarea"))
                .filter(shown)
                .slice(0, 14)
                .map((c) => `${String(c.id || c.getAttribute("name") || c.tagName).replace(/\d+/g, "N").slice(0, 26)}:${c.required || c.getAttribute("aria-required") === "true" ? "req" : "opt"}:${String(c.value ?? "").trim() ? "set" : "empty"}`),
              complaints: Array.from(scope.querySelectorAll('[class*="error" i], [class*="invalid" i], [role=alert]'))
                .filter(shown)
                .map((e) => (e.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60))
                .filter((t) => t && /required|invalid|must|select|enter|missing|format/i.test(t))
                .slice(0, 4),
            };
          })
          .catch(() => null);
        if (shape) console.log(`    oracle entry that marks nothing: ${JSON.stringify(shape).slice(0, 700)}`);
      }
      // Oracle's reader of the resume keeps one half of "Title, Employer" and
      // loses the other: AutoZone's copy had employers with no job title and
      // Sherwin-Williams' had titles with no employer. Whichever is missing
      // is on the same line of the resume as the half that was kept, or on
      // the line beside it.
      const boxOf = async (stem) => {
        const b = await form.$(`input[id^="${stem}-"]`).catch(() => null);
        return b && (await b.isVisible().catch(() => false)) ? b : null;
      };
      const employer = await boxOf("employerName");
      const jobTitle = await boxOf("jobTitle");
      const has = async (b) => (b ? String(await b.inputValue().catch(() => "")).trim() : "");
      const haveEmployer = await has(employer);
      const haveTitle = await has(jobTitle);
      const missing = employer && !haveEmployer && haveTitle ? employer : jobTitle && !haveTitle && haveEmployer ? jobTitle : null;
      const anchor = missing === employer ? haveTitle : haveEmployer;
      if (missing && anchor && resume) {
        const low = anchor.toLowerCase();
        const lines = resume.split(/\r?\n/).map((x) => x.trim());
        let at2 = lines.findIndex((x) => x.toLowerCase().includes(low));
        // "Staples, Inc." on the entry and "Staples" in the resume: the
        // name's first two words, then its first alone.
        let key = low;
        if (at2 < 0) {
          const w = low.replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((x) => x.length > 2 && !/^(inc|llc|ltd|corp|the|and|company)$/.test(x));
          for (const cand of [w.slice(0, 2).join(" "), w[0]]) {
            if (!cand || cand.length < 4) continue;
            at2 = lines.findIndex((x) => x.toLowerCase().includes(cand));
            if (at2 >= 0) { key = cand; break; }
          }
        }
        let value = "";
        if (at2 >= 0) {
          const DATE = /\b(19|20)\d{2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\b|present|current/gi;
          const clean = (b) => b.replace(DATE, " ").replace(/[()]/g, " ").replace(/\s+/g, " ").replace(/^[-–—|•·,\s]+|[-–—|•·,\s]+$/g, "").trim();
          const usable = (b) => b.length > 1 && b.length < 70 && !b.toLowerCase().includes(key) && !low.includes(b.toLowerCase()) && !/^[-•*]/.test(b) && !/^(experience|work history|employment|education|skills|summary)\b/i.test(b);
          const bits = lines[at2].split(/\s*(?:\||•|·|–|—|\sat\s|,|\s-\s)\s*/i).map(clean).filter(usable);
          // A place ("Princeton, NJ") is on these lines too and is neither.
          const notPlace = (b) => !/^[A-Z]{2}$/.test(b) && !/\b(nj|ny|pa|ct|new jersey|new york|remote)\b/i.test(b);
          value = bits.find(notPlace) ?? "";
          if (!value) {
            // One field to a line — title, place, employer, dates — puts the
            // title two lines above the employer and the employer two below.
            const order = missing === employer ? [1, 2, -1, -2] : [-1, -2, 1, 2];
            for (const near of order.map((d) => lines[at2 + d])) {
              const c = clean(String(near ?? ""));
              if (!usable(c) || !notPlace(c)) continue;
              if (/^(present|current)?$/i.test(c)) continue;
              value = c.split(/\s*(?:\||•|·|,)\s*/)[0];
              break;
            }
          }
        }
        if (value) {
          await missing.click({ timeout: 3000 }).catch(() => {});
          await missing.fill(value, { timeout: 4000 }).catch(() => {});
          await page.keyboard.press("Tab").catch(() => {});
          done = await oracleSave(page, form);
          console.log(`    oracle entry: ${missing === employer ? "employer" : "job title"} taken from the resume; ${done ? "saved" : "not saved"}`);
        } else {
          const shapeOf = (x) => {
            const t = String(x ?? "");
            return !t ? "blank" : `${t.length}c${/^[-•*]/.test(t) ? " bullet" : ""}${/\b(19|20)\d{2}\b/.test(t) ? " date" : ""}${/[|•·–—]|\s-\s|,/.test(t) ? " split" : ""}${/^[A-Z][A-Z &]{2,}$/.test(t) ? " heading" : ""}`;
          };
          const around = at2 >= 0 ? [-2, -1, 0, 1, 2].map((d) => shapeOf(lines[at2 + d])) : [];
          console.log(`    oracle entry: the resume does not show the ${missing === employer ? "employer" : "job title"} beside what the entry has (its line ${at2 >= 0 ? "found" : "not found"}; lines around it: ${JSON.stringify(around)})`);
        }
      } else if (employer || jobTitle) {
        console.log(`    oracle entry: title ${haveTitle ? "set" : "empty"}, employer ${haveEmployer ? "set" : "empty"} — nothing to complete from the resume`);
      }
      if (done) fixed++;
      else {
        for (const c of await form.$$("button").catch(() => [])) {
          if (!(await c.isVisible().catch(() => false))) continue;
          if (!/^cancel$/i.test(((await c.innerText().catch(() => "")) || "").trim())) continue;
          await c.click({ timeout: 2500 }).catch(() => {});
          break;
        }
        await page.waitForTimeout(1000);
      }
    }
  }
  // The country and the dialling code, last of all. Opening, saving or
  // removing an entry in the sections below redraws the form above them, and
  // those two boxes come back empty: they stood correct before the first
  // submit, correct after it was refused, and empty after the repairs —
  // sixteen rounds ended on "The Country field is required" for that. So
  // they are seen to once every entry has been dealt with, and nothing is
  // touched after them but the submit.
  if (!onlyReport) {
    await page.waitForTimeout(1500);
    await oracleAddress(page, form, profile);
    await oracleProbe(form, "at the end of the repairs");
  }
  console.log(`    oracle issue stops: ${JSON.stringify(Array.from(new Set(report)).slice(0, 10))}`);
  if (issueWords.length) console.log(`    oracle issues, in the form's words: ${JSON.stringify(issueWords.slice(0, 12))}`);
  return fixed;
}

/**
 * Which required Oracle boxes are still empty, by what they are — never by
 * what they hold. Oracle reports "1 out of 9 issues" at submit and names only
 * the first.
 */
async function oracleOpenItems(form) {
  const open = await form
    .evaluate(() => {
      const shown = (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      return Array.from(document.querySelectorAll("input, select, textarea"))
        .filter((c) => shown(c) && (c.required || c.getAttribute("aria-required") === "true" || c.getAttribute("aria-invalid") === "true"))
        .filter((c) => (c.type === "checkbox" || c.type === "radio" ? !c.checked : !String(c.value ?? "").trim()) || c.getAttribute("aria-invalid") === "true")
        .slice(0, 14)
        .map((c) => `${String(c.id || c.name || c.tagName).replace(/\d+/g, "N").slice(0, 44)}${c.getAttribute("aria-invalid") === "true" ? "!" : ""}`);
    })
    .catch(() => []);
  console.log(`    oracle: required and still open ${JSON.stringify(open)}`);
}

const HOST_LOCKS = new Map();
/** Run `fn` when nothing else is running for this host; others queue behind it. */
async function withHostLock(host, fn) {
  const before = HOST_LOCKS.get(host) ?? Promise.resolve();
  let release;
  const mine = new Promise((r) => (release = r));
  HOST_LOCKS.set(host, before.then(() => mine));
  await before;
  try {
    return await fn();
  } finally {
    release();
  }
}

async function oracleStart(page, profile, job) {
  const host = hostOf(page.url());
  const shown = async (el) => await el.isVisible().catch(() => false);
  const say = async (when) => {
    // What the screen is made of, never what is in it.
    const shape = await page
      .evaluate(() => {
        const vis = (e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        return {
          heads: Array.from(document.querySelectorAll("h1, h2, h3")).filter(vis).map((h) => (h.innerText || "").trim().slice(0, 40)).slice(0, 5),
          inputs: Array.from(document.querySelectorAll("input, select, textarea")).filter(vis).map((i) => `${i.tagName.toLowerCase()}:${i.type || ""}:${(i.id || i.name || "").replace(/\d+/g, "N").slice(0, 28)}`).slice(0, 14),
          buttons: Array.from(document.querySelectorAll("button, [role=button]")).filter(vis).map((b) => (b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 22)).filter(Boolean).slice(0, 12),
        };
      })
      .catch(() => null);
    console.log(`    oracle ${when}: ${JSON.stringify(shape).slice(0, 700)}`);
  };

  const emailBox = async () => {
    for (const el of await page.$$('input[id^="primary-email"], input[type=email], input[name*="email" i]').catch(() => [])) {
      if (await shown(el)) return el;
    }
    return null;
  };
  let email = await emailBox();
  // Still the posting's own page, its APPLY NOW unpressed. Four postings at
  // two employers on 28 Nov: "oracle has no email box", and then "no
  // submit button" on a page at job/<id> offering APPLY NOW twice, with
  // nothing on it to fill. Whatever kept the way in from being pressed, it
  // is pressed here, once, as a person would.
  if (!email && /\/job\/\d+\/?$/i.test(new URL(page.url()).pathname)) {
    let pressed = null;
    for (const b of await page.$$("button, a, [role=button]").catch(() => [])) {
      if (!(await shown(b))) continue;
      const t = plainWords(((await b.innerText().catch(() => "")) || (await b.getAttribute("aria-label").catch(() => "")) || "").replace(/\s+/g, " "));
      if (!/^apply( now)?$/i.test(t)) continue;
      await b.click({ timeout: 4000 }).catch(() => b.evaluate((n) => n.click()).catch(() => {}));
      pressed = t;
      break;
    }
    if (pressed) {
      console.log(`    oracle: still on the posting's own page; pressed "${pressed.slice(0, 20)}"`);
      await page.waitForLoadState("domcontentloaded").catch(() => {});
      await page.waitForSelector('input[id^="primary-email"], input[type=email]', { timeout: 15000 }).catch(() => {});
      await dismissBanners(page).catch(() => {});
      email = await emailBox();
    }
  }
  if (!email) {
    await say("has no email box");
    return {};
  }
  await email.fill(String(profile.email), { timeout: 5000 }).catch(() => {});

  // The terms box. Oracle draws its own, so the real input may be hidden
  // behind it; the label is what a person presses.
  for (const box of await page.$$('input[type=checkbox]').catch(() => [])) {
    try {
      if (await box.isChecked().catch(() => false)) continue;
      const text = ((await box.evaluate(readLabel).catch(() => "")) || "").toLowerCase();
      if (!/agree|terms|acknowledge|privacy|consent/.test(text)) continue;
      await box.check({ timeout: 2500 }).catch(async () => {
        const id = await box.getAttribute("id").catch(() => null);
        const label = id ? await page.$(`label[for="${id}"]`).catch(() => null) : null;
        if (label) await label.click({ timeout: 2500 }).catch(() => {});
        else await box.click({ force: true, timeout: 2500 }).catch(() => {});
      });
    } catch {
      /* one box must not end the attempt */
    }
  }

  if (await visibleCaptcha(page)) return { stop: { status: "needs_help", help_reason: "captcha", note: await checkNote(page, "on the first screen") } };

  const press = async (re) => {
    for (const b of await page.$$("button, [role=button], input[type=submit]").catch(() => [])) {
      if (!(await shown(b))) continue;
      const t = ((await b.innerText().catch(() => "")) || (await b.getAttribute("value").catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (!re.test(t)) continue;
      await b.click({ timeout: 4000 }).catch(() => b.click({ force: true, timeout: 4000 }).catch(() => {}));
      return t;
    }
    return null;
  };
  // From here on, a code that arrives is one this application asked for.
  const askedAt = Date.now();
  let went = await press(/^(next|continue)$/i);
  await page.waitForTimeout(3500);
  // Some portals put the terms in a dialog of their own, with AGREE on it,
  // and Next does nothing until that has been pressed.
  if (await press(/^(agree|i agree|accept)$/i)) {
    await page.waitForTimeout(2000);
    went = (await press(/^(next|continue)$/i)) ?? went;
    await page.waitForTimeout(4000);
  }
  if (await visibleCaptcha(page)) return { stop: { status: "needs_help", help_reason: "captcha", note: await checkNote(page, "after Next on the first screen") } };

  const codeBox = async () => {
    for (const el of await page.$$('input[autocomplete="one-time-code"], input[id*="pin" i], input[id*="code" i], input[maxlength="1"]').catch(() => [])) {
      if ((await shown(el)) && !/postal|zip|honey/i.test((await el.getAttribute("id").catch(() => "")) || "")) return el;
    }
    return null;
  };
  const body = ((await page.innerText("body").catch(() => "")) || "").toLowerCase();
  if ((await codeBox()) && /code|verif|pin/.test(body)) {
    console.log("    oracle: the portal emailed a code; reading it from the inbox");
    const code = await waitForVerificationCode(host, job.company, 10, 10_000, askedAt);
    if (!code) {
      await say("code never arrived");
      return { stop: { status: "needs_help", help_reason: "email_verification", note: "Oracle emailed a verification code and it could not be read from the inbox." } };
    }
    // One box, or one per character; typing at the first works for both.
    const first = await codeBox();
    if (!first) {
      await say("code box not found");
      return { stop: { status: "needs_help", help_reason: "email_verification", note: "Oracle asked for a code and no box for it was found." } };
    }
    await first.click({ timeout: 3000 }).catch(() => {});
    await page.keyboard.type(String(code), { delay: 60 }).catch(() => {});
    await page.waitForTimeout(800);
    await press(/^(verify|next|continue|submit|confirm)$/i);
    await page.waitForTimeout(5000);
  }
  await say(`after "${went ?? "no next button"}"`);
  // "You already applied for this job." in place of the form: the
  // application is with them, whichever run sent it.
  const now = ((await page.innerText("body").catch(() => "")) || "").toLowerCase();
  if (/you('ve| have)? already applied|already applied (for|to) this/.test(now)) {
    console.log("    oracle: the portal says this job has already been applied for");
    return { stop: { status: "applied", note: "already applied previously" } };
  }
  // Still on the email step after Next: said as that, with what the page
  // shows, rather than left for the form-filler to call "no form" (28 Nov:
  // one such posting was marked as no form and never offered again).
  const stillEmail = await page.$('input[id^="primary-email"]').catch(() => null);
  const others = await page.$$eval("input, select, textarea", (els) => els.filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !/primary-email|honey/i.test(e.id || e.name || "") && e.type !== "hidden" && e.type !== "checkbox";
  }).length).catch(() => 0);
  if (stillEmail && (await shown(stillEmail)) && others === 0) {
    const said = ((await page.evaluate(() => Array.from(document.querySelectorAll('[class*="error" i], [role=alert], [aria-live]')).map((e) => e.innerText || "").join(" ").replace(/\s+/g, " ").trim().slice(0, 140)).catch(() => "")) || "").trim();
    const ticked = await page.$$eval("input[type=checkbox]", (els) => els.length ? els.every((e) => e.checked) : null).catch(() => null);
    const hidden = await page.$$eval('textarea[id^="g-recaptcha-response"], textarea[id^="h-captcha-response"], input[name="cf-turnstile-response"]', (els) => els.map((e) => (/h-captcha/.test(e.id) ? "hcaptcha" : /recaptcha/.test(e.id) ? "recaptcha" : "turnstile"))).catch(() => []);
    const facts = `the notice box ${ticked === null ? "absent" : ticked ? "ticked" : "not ticked"}; the page said: ${said ? `"${said}"` : "nothing"}`;
    console.log(`    oracle: still on the email step after "${went ?? "no next button"}" (${hidden.length ? `an invisible ${[...new Set(hidden)].join("/")} check's field present; ` : ""}${facts.replace(/: ".*"$/, ": a message")})`);
    if (hidden.length) {
      return { stop: { status: "needs_help", help_reason: "captcha", note: `Oracle's first step did not move past the email after Next; its own invisible human check (${[...new Set(hidden)].join("/")}, its answer field present; ${facts}). Open it to finish.` } };
    }
    return { stop: { status: "needs_help", help_reason: "error", note: `Oracle's first step did not move past the email after Next (${facts}); this program's to look into. Nothing was sent.` } };
  }
  return { ok: true };
}

/**
 * Open an activation link without losing the page we are on.
 *
 * In its own tab, because this is called after a sign-in that has already
 * landed somewhere useful — navigating the main page away would throw that
 * away to visit a link that only needs to be fetched.
 */
async function openVerificationLink(page, link) {
  const tab = await page.context().newPage().catch(() => null);
  if (!tab) return false;
  try {
    await tab.goto(link, { waitUntil: "domcontentloaded", timeout: 45000 });
    await tab.waitForTimeout(3000);
    const text = ((await tab.innerText("body").catch(() => "")) || "").toLowerCase();
    // An already-used link means the account IS verified, which is the
    // outcome we wanted; only expiry or an outright rejection is a failure.
    const dead = /expired|no longer valid|invalid link|link is not valid/.test(text);
    console.log(
      `    opened the verification link from the inbox${dead ? " — the portal says it has expired" : ""}`,
    );
    return !dead;
  } catch (e) {
    console.log(`    could not open the verification link: ${String(e?.message ?? e).slice(0, 80)}`);
    return false;
  } finally {
    await tab.close().catch(() => {});
  }
}

/**
 * Wait for the portal's verification link to reach the connected mailbox.
 *
 * Polled rather than asked once: the mail takes a few seconds to tens of
 * seconds to arrive, and asking immediately would always come back empty.
 * The panel does the reading — the applier has no Gmail credentials and
 * should not have any.
 */
/** The security code a portal has just emailed, polled the same way. */
const USED_CODES = new Set();

// Employers whose portal has emailed a code in this run.
const CODE_ASKED = new Set();
async function waitForVerificationCode(host, company, attempts = 6, gapMs = 10_000, since = null) {
  CODE_ASKED.add(String(company ?? "").toLowerCase().trim());
  used("emailed code asked for");
  const base = (process.env.APP_URL || "https://applynow.lol").replace(/\/+$/, "");
  const key = process.env.ENGINE_API_KEY;
  if (!key) {
    console.log("    no ENGINE_API_KEY on this run, so the code cannot be read");
    return null;
  }

  for (let i = 0; i < attempts; i++) {
    // The mailbox has to receive it first; asking immediately always misses.
    await new Promise((r) => setTimeout(r, i === 0 ? 8000 : gapMs));
    try {
      const res = await fetch(`${base}/api/public/email/verify-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-engine-key": key, ...ACT_AS },
        // `since`: only a message that arrived after this application asked
        // for its code. An employer's earlier codes — thirty of them, on a
        // day of testing — name the same company and look the same.
        body: JSON.stringify({ host, company, ...(since ? { since: new Date(since - 20_000).toISOString() } : {}) }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) { console.log(`    asking for the code: HTTP ${res.status}`); continue; }
      const data = await res.json();
      if (data?.error) console.log(`    the code lookup said: ${String(data.error).slice(0, 110)}`);
      if (data?.code) {
        const code = String(data.code);
        secret(code); // a code that was sent is not printed, by anything
        // The email names the employer and nothing else, so two applications
        // to the same company cannot be told apart by it. A code another
        // application in this run has already typed is not this one's;
        // keep waiting for a newer message.
        if (USED_CODES.has(code)) {
          console.log("    the newest code was already used by another application; waiting for the next");
          continue;
        }
        USED_CODES.add(code);
        console.log(`    got the code from the inbox`);
        used("emailed code read");
        return code;
      }
    } catch (e) {
      console.log(`    could not ask for the code: ${String(e?.message ?? e).slice(0, 90)}`);
    }
  }
  console.log(`    no security code for ${host} after ${attempts} checks`);
  return null;
}

async function waitForVerificationLink(host, attempts = 8, gapMs = 8000, kind = "activate") {
  const base = (process.env.APP_URL || "https://applynow.lol").replace(/\/+$/, "");
  const key = process.env.ENGINE_API_KEY;
  if (!key) {
    console.log("    no ENGINE_API_KEY on this run, so the inbox cannot be read for the link");
    return null;
  }

  for (let i = 0; i < attempts; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 4000 : gapMs));
    try {
      const res = await fetch(`${base}/api/public/email/verify-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-engine-key": key, ...ACT_AS },
        body: JSON.stringify({ host, kind }),
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) {
        console.log(`    asking for the verification link: HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      if (data?.error) console.log(`    verification link lookup said: ${String(data.error).slice(0, 120)}`);
      if (data?.url) {
        // A panel that predates "kind" answers every request with an
        // activation link; that is not the one a reset is waiting for.
        const looksReset = /reset|forgot|password/i.test(String(data.url).replace(host, ""));
        if ((kind === "reset") === looksReset) return String(data.url);
      }
    } catch (e) {
      console.log(`    could not ask for the verification link: ${String(e?.message ?? e).slice(0, 100)}`);
    }
  }
  console.log(`    no verification link for ${host} after ${attempts} checks`);
  return null;
}

async function saveAccount(host, email, password, status, jobId, note) {
  // on_conflict=user_id,host, and it matters more than it looks.
  //
  // Without it PostgREST resolves a merge-duplicates upsert against the
  // PRIMARY KEY, which here is a generated uuid and can never collide. So
  // every update tried to INSERT a second row for the same host, hit the
  // unique constraint, returned 409 — and the catch below threw the error
  // away. This function has never once updated an existing row.
  //
  // That is why marking a dead account "failed" did nothing, why the same
  // bogus password was retried run after run, and why a registration that
  // had already been attempted could never be attempted again.
  try {
    await db("site_accounts?on_conflict=user_id,host", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        { host, email, password, status, job_id: jobId, note,
          last_used_at: new Date().toISOString() },
      ]),
    });
  } catch (e) {
    // Said out loud. A silent failure here is invisible and permanent.
    console.log(`    could not save the account for ${host}: ${String(e?.message ?? e).slice(0, 120)}`);
  }
}

// ---------------------------------------------------------------------------
// Getting to the form
// ---------------------------------------------------------------------------
//
// The first real run filled 0 fields on both jobs and reported "no submit
// button". Neither posting was broken — the form was never on screen.
//
// Two reasons, and every major ATS has at least one of them:
//
//  1. The job URL shows the DESCRIPTION. Greenhouse, Lever, Ashby and Workday
//     all keep the form behind an "Apply" button, so a page that has just
//     loaded genuinely has no inputs on it.
//  2. The form is in an IFRAME. Company careers pages routinely embed the ATS
//     rather than redirect to it, and page.$$ only ever sees the top frame.
//
// A fixed 2.5 second wait made both worse: these are React apps, and the
// fields often render after it has elapsed.

/** Every frame on the page, the main one first. */
function framesOf(page) {
  const main = page.mainFrame();
  return [main, ...page.frames().filter((f) => f !== main)];
}

/** Count the fields a human would actually be asked to fill. */
async function fieldCount(frame) {
  return frame
    .$$eval("input, select, textarea", (els) =>
      els.filter((e) => {
        const t = (e.getAttribute("type") || "").toLowerCase();
        if (["hidden", "submit", "button", "image", "reset"].includes(t)) return false;
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }).length,
    )
    .catch(() => 0);
}

/** Whichever frame holds the most fields — that is the application form. */
async function richestFrame(page) {
  let best = page.mainFrame();
  let bestCount = -1;
  for (const frame of framesOf(page)) {
    const n = await fieldCount(frame);
    if (n > bestCount) {
      best = frame;
      bestCount = n;
    }
  }
  return { frame: best, count: Math.max(0, bestCount) };
}

const SUBMIT_SELECTOR =
  'button:has-text("Submit"), button:has-text("Submit Application"), ' +
  'button:has-text("Send Application"), button:has-text("Submit application"), ' +
  'input[type=submit], button[type=submit]';

/**
 * The submit control, looked for in the form's frame first and the page
 * second. Reporting "no submit button" while looking at the wrong frame is
 * what turned two perfectly ordinary postings into needs_help.
 */
/** Whether this screen shows a Next or Continue button (a form of several steps). */
async function nextShown(page, frame) {
  for (const root of [frame, page]) {
    for (const b of (await root.$$("button, input[type=button], input[type=submit], [role=button]").catch(() => [])).slice(0, 120)) {
      const t = ((await b.innerText().catch(() => "")) || (await b.getAttribute("value").catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (t.length < 40 && /^(next|continue|next step|save (and|&) continue)\b/i.test(t) && (await b.isVisible().catch(() => false))) return true;
    }
  }
  return false;
}

async function findSubmit(page, frame) {
  let hiddenSubmit = null;
  // A sentence is not a button's name.
  //
  // "Submit" is matched anywhere in a button's text, and Workday lists each
  // error at the top of the screen as a button: "Error-Prologis uses
  // HiredScore … applications submitted …". That was taken for the submit
  // button, pressed, and the application filed as sent-but-unconfirmed when
  // nothing had been sent at all.
  for (const root of [frame, page]) {
    for (const el of (await root.$$(SUBMIT_SELECTOR).catch(() => [])).slice(0, 15)) {
      try {
        const text = (
          (await el.innerText().catch(() => "")) ||
          (await el.getAttribute("value").catch(() => "")) ||
          ""
        )
          .replace(/\s+/g, " ")
          .trim();
        if (text.length > 44 || /^error\b/i.test(text)) continue;
        const inErrors = await el
          .evaluate((n) => !!n.closest('[data-automation-id="errorHeading"], [data-automation-id*="errorMessage" i], [role=alert]'))
          .catch(() => false);
        if (inErrors) continue;
        // A Submit inside a step not yet shown (a form of several steps
        // drawn all at once, the later ones hidden) is not this screen's
        // button: pressed early, the form refused it and the application was
        // filed as sent-unconfirmed, never to be sent (benchmark, 30 Nov).
        // Kept as a last resort for a form whose real button is hidden
        // behind a drawn one, where no Next is there to press instead.
        if (!(await el.isVisible().catch(() => true))) {
          hiddenSubmit ??= el;
          continue;
        }
        return el;
      } catch {
        /* keep looking */
      }
    }
  }
  if (hiddenSubmit && !(await nextShown(page, frame))) return hiddenSubmit;
  // A link dressed as the button. One careers site took eighteen answers and
  // offered "SUBMIT APPLICATION" as an <a>; only its exact words are taken,
  // since a link that merely says "apply" goes somewhere else.
  for (const root of [frame, page]) {
    for (const el of (await root.$$('a, [role=button], div[onclick], span[onclick]').catch(() => [])).slice(0, 200)) {
      const text = ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (!/^(submit|submit (my |your |the )?application|send (my |your )?application)$/i.test(text)) continue;
      if (await el.isVisible().catch(() => false)) return el;
    }
  }
  // SuccessFactors draws its "Apply" as a link or a span, not a button the
  // usual search knows. By its exact word, then; and where even that finds
  // nothing, what the page does offer is written down once.
  if (/successfactors\.|sapsf\./i.test(hostOf(page.url()) ?? "")) {
    const offered = [];
    for (const root of [frame, page]) {
      for (const el of (await root.$$('button, a, input[type=button], input[type=submit], [role=button], span[onclick]').catch(() => [])).slice(0, 160)) {
        if (!(await el.isVisible().catch(() => false))) continue;
        const text = ((await el.innerText().catch(() => "")) || (await el.getAttribute("value").catch(() => "")) || (await el.getAttribute("title").catch(() => "")) || "").replace(/\s+/g, " ").trim();
        if (!text || text.length > 30) continue;
        if (/^(apply|apply now|submit|submit application|send application|finish)$/i.test(text)) return el;
        if (!offered.includes(text)) offered.push(text);
      }
    }
    const here = page.url();
    if (!SF_SAID.has(here)) {
      SF_SAID.add(here);
      console.log(`    successfactors: no button to send the form by; the page offers ${JSON.stringify(offered.slice(-24))}`);
    }
  }
  return null;
}
const SF_SAID = new Set();

/**
 * A wizard screen that would not move on, said as what stopped it. Where
 * every item it names is a question nothing on file answers, the answers
 * are the person's (they are on the Answers page): said as that, "Stopped
 * on", so no report counts it as this program's defect. Otherwise the
 * portal's own words, as before.
 */
function refusedScreen(filled, blockedBy, unknown) {
  const names = refusalNames(blockedBy);
  const open = unansweredOf(names, unknown);
  if (names.length && open.length === names.length) {
    console.log(`    the screen was refused over ${open.length} question(s) with no answer on file; set out for the person's answers`);
    return {
      status: "needs_help",
      help_reason: "incomplete",
      filled,
      note:
        `Filled ${filled} fields, then the portal refused to move past this screen over ${open.length} question(s) ` +
        `with no answer on file (they are on the Answers page). Stopped on: ${open.slice(0, 3).map((q) => q.replace(/[;|[\]]/g, ",").slice(0, 90)).join("; ")}`.slice(0, 300),
    };
  }
  return {
    status: "needs_help",
    help_reason: "incomplete",
    filled,
    // An item's own semicolons (a list of the employer's companies) are not
    // item breaks: the answers path reads the note by them (answerpath.mjs stopsOf).
    note: `Filled ${filled} fields, then the portal refused to move past this screen over: ${(names.length ? names : blockedBy).map((n) => String(n).replace(/[;|]/g, ",")).join("; ")}`.slice(0, 300),
  };
}

// Workday names its wizard button in markup; everyone else only in words.
const NEXT_SELECTORS = [
  '[data-automation-id="bottom-navigation-next-button"]',
  '[data-automation-id="pageFooterNextButton"]',
  'button:has-text("Save and Continue")',
  'button:has-text("Save and continue")',
  'button:has-text("Continue")',
  'button:has-text("Next")',
  // ADP draws its buttons as components of its own: the way on from its
  // first screen is one of these, and was not seen as a button at all.
  'sdf-button:has-text("Continue")',
  'sdf-button:has-text("Next")',
  '[role=button]:has-text("Continue")',
  '[role=button]:has-text("Next")',
];

// "Continue with LinkedIn" is not the next page of the form, and clicking it
// hands the application to a third party. "Back" is the next page in the
// wrong direction.
const NOT_NEXT_RE =
  /sign in|log in|linkedin|indeed|google|facebook|apple|guest|autofill|upload|cancel|back|previous|cookie|accept|decline/i;

/**
 * What screen we are looking at, cheaply. Compared before and after a click
 * to tell "advanced" from "clicked and nothing happened" — two outcomes the
 * old code could not distinguish, which is how six identical passes over
 * Workday page one were reported as one pass over a form with no submit.
 */
async function screenSignature(frame) {
  return await frame
    .evaluate((drawn) => {
      const head = (document.querySelector("h1, h2")?.innerText ?? "").trim().slice(0, 60);
      const ids = Array.from(document.querySelectorAll("input, select, textarea"))
        .map((e) => e.getAttribute("data-automation-id") || e.id || e.name || "")
        .filter(Boolean)
        .slice(0, 40)
        .join(",");
      // Two Workday screens in a row drawn only with list buttons, under the
      // same heading, read as one screen: the press that moved on was taken
      // for a refusal. The step the progress bar marks, the screen's own
      // headings and the questions its drawn controls ask tell them apart.
      const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const step = (document.querySelector('[data-automation-id="progressBarActiveStep"], [aria-current="step"]')?.innerText ?? "").trim().slice(0, 40);
      const subs = Array.from(document.querySelectorAll("h3, [role=heading]")).filter(shown).map((h) => (h.innerText ?? "").trim().slice(0, 30)).slice(0, 4).join("/");
      const controls = Array.from(document.querySelectorAll(drawn))
        .filter((e) => !/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && shown(e))
        .map((e) => e.getAttribute("data-automation-id") || e.id || e.getAttribute("aria-label")?.slice(0, 24) || "")
        .filter(Boolean)
        .slice(0, 30)
        .join(",");
      return `${location.pathname}|${head}|${ids}|${step}|${subs}|${controls}`;
    }, FIELD_SELECTOR)
    .catch(() => "");
}

/** Move to the next page of a multi-page application. True only if it moved. */
/**
 * ADP's check that the applicant is who the form says: after its first
 * screen a pane offers to send a code — to the email on the form, or by
 * text — and waits for it to be typed in. The email is chosen, the code is
 * read from the connected mailbox as an employer's security code is, and
 * typed. Nothing is got round: it is the applicant's own code, sent to the
 * applicant's own mailbox.
 */
async function adpVerify(page, job) {
  const pane = page.locator("sdf-focus-pane, sdf-modal, [role=dialog]").filter({ has: page.locator('sdf-button:has-text("Send"), button:has-text("Send")') }).first();
  if (!(await pane.isVisible().catch(() => false))) return false;
  const shapeOf = async () =>
    await pane
      .evaluate((root) => {
        const deep = (r, out = []) => {
          for (const n of r.querySelectorAll("*")) {
            out.push(n);
            if (n.shadowRoot) deep(n.shadowRoot, out);
          }
          return out;
        };
        const all = deep(root);
        const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
        return {
          picks: all.filter((n) => /^(SDF-RADIO|SDF-RADIO-BUTTON)$/.test(n.tagName) || (n.tagName === "INPUT" && n.type === "radio")).filter(seen).map((n) => (n.innerText || n.getAttribute("label") || n.getAttribute("aria-label") || n.value || "").replace(/\S+@\S+/g, "[address]").replace(/\d/g, "#").replace(/\s+/g, " ").trim().slice(0, 40)),
          boxes: all.filter((n) => n.tagName === "INPUT" && !["radio", "checkbox", "hidden"].includes(n.type)).filter(seen).map((n) => `${n.type}:${n.maxLength}:${(n.getAttribute("aria-label") || n.name || n.id || "").slice(0, 24)}`),
          buttons: all.filter((n) => /^(SDF-BUTTON|BUTTON)$/.test(n.tagName)).filter(seen).map((n) => (n.innerText || n.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 24)).filter(Boolean),
        };
      })
      .catch(() => null);
  console.log(`    ADP asks to send a code: ${JSON.stringify(await shapeOf())}`);
  // By email, where the pane offers a choice. Its two choices are radio
  // buttons whose values are CELL_PHONE and EMAIL and whose words are drawn
  // elsewhere; left as it opened, the code went to the phone, and ADP
  // answered that the email belonged to an account with another number.
  // The email's button is chosen by its value, and what is chosen is read
  // back before anything is sent.
  // They turned out not to be inputs at all but ADP's own components, each
  // carrying its value: nothing read as chosen, before or after.
  const own = pane.locator('sdf-radio[value="EMAIL" i], sdf-radio-button[value="EMAIL" i], [role=radio][value="EMAIL" i], [data-value="EMAIL" i]').first();
  if ((await own.count().catch(() => 0)) > 0) {
    await own.click({ force: true, timeout: 3000 }).catch(() => {});
    await own.evaluate((r) => {
      const inner = r.shadowRoot?.querySelector("input, [role=radio], label, button");
      if (inner && !(r.checked || r.hasAttribute("checked") || r.getAttribute("aria-checked") === "true")) inner.click();
    }).catch(() => {});
    const state = await pane
      .evaluate((root) => {
        const deep = (r, out = []) => {
          for (const n of r.querySelectorAll("*")) {
            if (/^SDF-RADIO/.test(n.tagName) || n.getAttribute("role") === "radio") out.push(n);
            if (n.shadowRoot) deep(n.shadowRoot, out);
          }
          return out;
        };
        return deep(root).map((n) => `${n.getAttribute("value") ?? n.value ?? "?"}:${n.checked === true || n.hasAttribute("checked") || n.getAttribute("aria-checked") === "true" ? "on" : "off"}`);
      })
      .catch(() => null);
    console.log(`    ADP's choices now read: ${JSON.stringify(state)}`);
  }
  const mail = pane.locator('input[type=radio][value="EMAIL" i]').first();
  if ((await mail.count().catch(() => 0)) > 0) {
    await mail.check({ force: true, timeout: 3000 }).catch(() => {});
    if (!(await mail.isChecked().catch(() => false))) {
      await mail.evaluate((r) => {
        const host = r.getRootNode().host ?? r.closest("sdf-radio, sdf-radio-button, label") ?? r;
        host.click();
        if (!r.checked) r.click();
      }).catch(() => {});
    }
  } else {
    const byMail = pane.locator('sdf-radio:has-text("mail"), sdf-radio-button:has-text("mail"), label:has-text("mail")').first();
    if (await byMail.isVisible().catch(() => false)) await byMail.click({ timeout: 3000 }).catch(() => {});
  }
  const chosen = await pane
    .evaluate((root) => {
      const deep = (r, out = []) => {
        for (const n of r.querySelectorAll("*")) {
          if (n.tagName === "INPUT" && n.type === "radio") out.push(n);
          if (n.shadowRoot) deep(n.shadowRoot, out);
        }
        return out;
      };
      return deep(root).filter((r) => r.checked).map((r) => r.value);
    })
    .catch(() => null);
  console.log(`    the code is to be sent by: ${JSON.stringify(chosen)}`);
  const askedAt = Date.now();
  await pane.locator('sdf-button:has-text("Send"), button:has-text("Send")').first().click({ timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(3500);
  const after = await shapeOf();
  console.log(`    after Send, the pane holds: ${JSON.stringify(after)}`);
  // The pane closes on Send, and the box for the code is on the page itself.
  let box = pane.locator('input:not([type=radio]):not([type=checkbox]):not([type=hidden])').first();
  let onPage = false;
  if (!(await box.isVisible().catch(() => false))) {
    box = page.locator('#oneTimePassWord, input[id*=onetime i], input[name*=onetime i], input[id*=otp i]').first();
    for (let i = 0; i < 8 && !(await box.isVisible().catch(() => false)); i++) await page.waitForTimeout(1000);
    if (!(await box.isVisible().catch(() => false))) return false;
    onPage = true;
  }
  console.log(`    ADP sent its code and waits for it ${onPage ? "on the page" : "in the pane"}`);
  const code = await waitForVerificationCode(hostOf(page.url()), null, 9, 10_000, askedAt);
  if (!code) return false;
  await box.click({ timeout: 3000 }).catch(() => {});
  await page.keyboard.type(code, { delay: 60 });
  await page.waitForTimeout(600);
  const scope = onPage ? page : pane;
  const go = scope.locator('sdf-button, button').filter({ hasText: /^\s*(verify|submit|confirm|done)\s*$/i }).filter({ visible: true }).first();
  if (await go.isVisible().catch(() => false)) await go.click({ timeout: 5000 }).catch(() => {});
  else await page.keyboard.press("Enter").catch(() => {});
  await page.waitForTimeout(6000);
  const still = await box.isVisible().catch(() => false);
  console.log(`    typed ADP's code; its box is ${still ? "still there" : "gone"}`);
  return !still;
}

/**
 * Workday's availability screen: a row for each day, and it will not go on
 * until "at least 1 checkbox or any time slot" is chosen. Applying is
 * already the claim to be available for the job's hours, so each day's "any
 * time" is ticked where the screen offers one. A box that says not
 * available is never ticked. Where nothing reads as "any time", what the
 * boxes do say is printed, so the next look is not blind.
 */
async function workdayAvailability(page, form) {
  if (!/myworkday(jobs|site)?\.com$/i.test(hostOf(page.url()) ?? "")) return 0;
  const said = await form.evaluate(() => (document.body?.innerText ?? "").slice(0, 6000)).catch(() => "");
  if (!/time slot|\bavailability\b/i.test(said) || !/monday|tuesday|weekday|weekend/i.test(said)) return 0;
  const boxes = await form.$$('input[type=checkbox], [role=checkbox]').catch(() => []);
  const seen = [];
  let ticked = 0;
  for (const box of boxes.slice(0, 80)) {
    const label = ((await box.evaluate(readLabel).catch(() => "")) || "").replace(/\s+/g, " ").trim();
    if (seen.length < 16) seen.push(label.slice(0, 28));
    if (!/\b(any ?time|all day|open availability|fully available|flexible)\b/i.test(label)) continue;
    if (/\b(not|un)\s?available\b|\bnone\b/i.test(label)) continue;
    const on = (await box.isChecked().catch(() => false)) || (await box.getAttribute("aria-checked").catch(() => null)) === "true";
    if (on) continue;
    await box.click({ force: true, timeout: 3000 }).catch(() => {});
    ticked++;
  }
  if (ticked) console.log(`    availability: "any time" ticked on ${ticked} row(s)`);
  // The other shape of the same screen: "In general, employees work a
  // variety of days… which days are you available?" over a box for each
  // day, and again for shifts. Every box under such a sentence carries the
  // sentence as its label; its own word — Monday, Evenings — sits beside
  // it. Each is ticked, except one that says none or not available.
  if (!ticked) {
    const own = [];
    for (const box of boxes.slice(0, 80)) {
      const label = ((await box.evaluate(readLabel).catch(() => "")) || "").toLowerCase();
      if (!/employees work a variety of|in addition to employees working/.test(label)) continue;
      const word = await box
        .evaluate((n) => {
          const byFor = n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null;
          const near = byFor?.innerText || n.closest("label")?.innerText || n.getAttribute("aria-label") || n.parentElement?.innerText || "";
          return String(near).replace(/\s+/g, " ").trim().slice(0, 40);
        })
        .catch(() => "");
      if (own.length < 20) own.push(word);
      if (/\b(none|not available|unavailable|unable|n\/a)\b/i.test(word)) continue;
      const on = (await box.isChecked().catch(() => false)) || (await box.getAttribute("aria-checked").catch(() => null)) === "true";
      if (on) continue;
      await box.click({ force: true, timeout: 3000 }).catch(() => {});
      ticked++;
    }
    if (own.length) console.log(`    availability: ${ticked} day/shift box(es) ticked; they read ${JSON.stringify(own)}`);
  }
  console.log(ticked ? `    availability: ticked ${ticked} in all` : `    availability: nothing reads as "any time"; the boxes say ${JSON.stringify(seen)}`);
  return ticked;
}

/**
 * Workday's self-identification screen closes with the applicant's name
 * and the date it is signed on: a box, and a date drawn as three
 * spinbuttons (month, day, year) whose own labels say only "Month", "Day"
 * and "Year". The field walk reads those three words and nothing of the
 * question around them, so a finished application stopped with "7 required
 * items are still empty: name; month; day; year; …". The name is the
 * person's own and the date is today's: both are filled here, once, and
 * only inside the signing block of that screen. Nothing else is answered.
 */
async function workdaySigning(page, form, profile) {
  if (!/myworkday(jobs|site)?\.com$/i.test(hostOf(page.url()) ?? "")) return 0;
  const blocks = await form
    .$$('[data-automation-id^="formField-"]')
    .catch(() => []);
  if (!blocks.length) return 0;
  const said = await form.evaluate(() => (document.body?.innerText ?? "").slice(0, 8000)).catch(() => "");
  // The signing block of a self-identification screen, and only that.
  if (!/disabilit|self[- ]?identif|voluntary self|signature/i.test(said)) return 0;
  let filled = 0;
  const today = new Date();
  // The disability set: three boxes, the last of which declines. With an
  // answer on file the field walk ticks the box that says it; with none,
  // the set's own way of declining is ticked, as every other portal's
  // self-identification is left (selfIdGroups) and as Workday's own lists
  // of the same are. Only where no box of the set is ticked yet.
  const onFile = answerQuestion("Please check one of the boxes below: disability status", profile);
  // Only while declining is still chosen for everybody: with the person's
  // standing choices in force (intel.mjs) a set nobody chose for is left
  // unticked, and a form that insists on it waits for their choice.
  // And where the answer on file is itself a way of declining (the person's
  // standing choice): the set's own way of declining is that answer, in a
  // set whose third box says nothing the field walk knows it by.
  const declinesItself = /\b(do not|don'?t) (want|wish) to (answer|self[- ]?identify|say)|prefer not|\bdecline/i.test(String(onFile ?? ""));
  if ((!onFile && DECLINE_BY_DEFAULT) || declinesItself) {
    const decline = await form
      .evaluate(() => {
        for (const set of document.querySelectorAll("fieldset, [data-automation-id^='formField']")) {
          const boxes = Array.from(set.querySelectorAll("input[type=checkbox]"));
          if (boxes.length < 2 || !/disabilit/i.test(set.innerText ?? "")) continue;
          if (boxes.some((c) => c.checked)) return null;
          const words = (c) => ((c.id && document.querySelector(`label[for="${CSS.escape(c.id)}"]`)?.innerText) || c.closest("label")?.innerText || c.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
          const own = boxes.find((c) => /\b(do not|don'?t) (want|wish) to (answer|self[- ]?identify)|prefer not to (answer|say)|i decline/i.test(words(c)));
          if (!own) return null;
          own.setAttribute("data-ap-decline", "1");
          return true;
        }
        return null;
      })
      .catch(() => null);
    if (decline) {
      const box = await form.$('[data-ap-decline="1"]').catch(() => null);
      if (box && (await checkBox(box, "disability: decline to answer").catch(() => false))) {
        filled++;
        console.log(declinesItself ? "    self-identification: the answer on file declines, so the set's own way of declining is ticked" : "    self-identification: nothing on file, so the set's own way of declining is ticked");
      }
    }
  }
  for (const b of blocks.slice(0, 40)) {
    const about = await b
      .evaluate((n) => ({
        key: (n.getAttribute("data-automation-id") || "").replace(/^formField-/, ""),
        label: (n.querySelector("label, legend")?.innerText || "").replace(/\*/g, "").replace(/\s+/g, " ").trim(),
        parts: n.querySelectorAll('[data-automation-id^="dateSection"][data-automation-id$="-input"], [id*="dateSectionMonth-input"], [id*="dateSectionDay-input"], [id*="dateSectionYear-input"]').length,
      }))
      .catch(() => null);
    if (!about) continue;
    const dateBlock = about.parts >= 2 && (/date ?signed|signedon|signaturedate|todaysdate/i.test(about.key) || /^(date|today'?s date|date signed)$/i.test(about.label));
    const nameBlock = !about.parts && (/^(name|signaturename|fullname|legalname)$/i.test(about.key) || (/^(your )?name$/i.test(about.label) && /^name/i.test(about.key)));
    if (dateBlock) {
      for (const [part, value] of [["Month", today.getMonth() + 1], ["Day", today.getDate()], ["Year", today.getFullYear()]]) {
        const box = await b.$(`[data-automation-id="dateSection${part}-input"], [id$="dateSection${part}-input"]`).catch(() => null);
        if (!box) continue;
        const now = String((await box.inputValue().catch(() => "")) || (await box.getAttribute("aria-valuenow").catch(() => "")) || "").trim();
        if (now) continue;
        await box.click({ force: true, timeout: 3000 }).catch(() => {});
        await page.keyboard.type(String(value), { delay: 40 }).catch(() => {});
        // A box that takes keys but not events from the keyboard: its value set and said.
        if (!String((await box.inputValue().catch(() => "")) || "").trim()) {
          await box.fill(String(value)).catch(() => {});
          await box.dispatchEvent("change").catch(() => {});
        }
        if (String((await box.inputValue().catch(() => "")) || "").trim()) filled++;
      }
      if (filled) console.log("    signing: today's date entered beside the signature");
    } else if (nameBlock && profile?.full_name) {
      const box = await b.$("input:not([type=hidden]):not([type=checkbox]):not([type=radio])").catch(() => null);
      if (!box || String((await box.inputValue().catch(() => "")) || "").trim()) continue;
      await box.fill(String(profile.full_name)).catch(() => {});
      if (String((await box.inputValue().catch(() => "")) || "").trim()) { filled++; console.log("    signing: the person's own name typed as the signature"); }
    }
  }
  return filled;
}

async function advanceStep(page, form, stepNo, job = null) {
  await workdayAvailability(page, form).catch(() => 0);
  let found = null;
  for (const sel of NEXT_SELECTORS) {
    for (const el of (await form.$$(sel).catch(() => [])).slice(0, 6)) {
      const text = ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      const aria = (await el.getAttribute("aria-label").catch(() => "")) || "";
      const words = `${text} ${aria}`.trim();
      if (NOT_NEXT_RE.test(words)) continue;
      // A "next" button that sends the application (Workday's last screen
      // names its footer button Submit) is pressed only through the Submit
      // gate (beforeFinalSubmit), never as a step.
      if (finalWords(text) || finalWords(aria)) {
        console.log(`    step ${stepNo}: the way on is "${words.slice(0, 30)}", which sends the application; not pressed as a step`);
        continue;
      }
      if (!(await el.isVisible().catch(() => false))) continue;
      found = {
        el,
        words: words.slice(0, 40) || sel,
        enabled: await el.isEnabled().catch(() => false),
      };
      break;
    }
    if (found) break;
  }

  if (!found) {
    console.log(`    step ${stepNo}: no submit and no next button on this screen`);
    return { ok: false, rejected: [] };
  }

  const before = await screenSignature(form);
  await found.el.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});

  // force, because an ordinary click on a Workday control hangs on
  // "scrolling into view" — the fault that blocked registration for hours.
  const clicked = await found.el
    .click({ timeout: 8000, force: true })
    .then(() => true)
    .catch((e) => String(e?.message ?? e).split("\n")[0].slice(0, 90));

  if (clicked !== true) {
    console.log(`    step ${stepNo}: clicking "${found.words}" failed: ${clicked}`);
    return { ok: false, rejected: [] };
  }

  const after =
    (await until(
      async () => {
        const now = await screenSignature(form);
        return now && now !== before ? now : null;
      },
      12000,
      350,
    )) ?? before;

  // An unreadable signature is not evidence either way, so give the click the
  // benefit of the doubt and let the next pass judge the screen it finds.
  if (!before || !after) {
    console.log(`    step ${stepNo}: clicked "${found.words}", could not read the screen`);
    return { ok: true, rejected: [] };
  }

  if (after === before) {
    // The click landed and nothing moved, which means the page rejected
    // something. Say what, rather than reporting a dead end.
    // The innerText of a rejected widget is its own placeholder — "Select
    // One", "Yes No" — which names nothing. The LABEL is what says which
    // question was left unanswered, so read that and the markup around it.
    const errs = [];
    // Only what is on the screen: Workday keeps an empty, hidden error
    // banner on every screen, and it was read as a refusal.
    const shownErrs = [];
    for (const el of (await form.$$('[aria-invalid="true"], [data-automation-id*="error" i]').catch(() => [])).slice(0, 24)) {
      if (shownErrs.length >= 6) break;
      if (await el.isVisible().catch(() => false)) shownErrs.push(el);
    }
    for (const el of shownErrs) {
      const about = await el
        .evaluate((n) => ({
          tag: n.tagName,
          id: n.getAttribute("data-automation-id") ?? n.id ?? null,
          role: n.getAttribute("role") ?? n.getAttribute("aria-haspopup") ?? null,
          shows: (n.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, (n.getAttribute("data-automation-id") ?? n.id) === "errorHeading" ? 200 : 40),
          // What is INSIDE it. A pass written for role="radio" found nothing
          // in the group this portal keeps rejecting and could not say what
          // it had instead, so describe the children rather than guess a
          // fourth time at markup nobody has looked at.
          kids: Array.from(n.querySelectorAll("*"))
            .slice(0, 8)
            .map(
              (c) =>
                `${c.tagName}${c.getAttribute("role") ? `[${c.getAttribute("role")}]` : ""}` +
                `${c.getAttribute("type") ? `:${c.getAttribute("type")}` : ""}` +
                `${c.getAttribute("data-automation-id") ? `#${c.getAttribute("data-automation-id")}` : ""}`,
            ),
        }))
        .catch(() => null);
      const label = (await el.evaluate(readLabel).catch(() => "")) || "";
      errs.push({ label: String(label).slice(0, 90), ...(about ?? {}) });
    }
    // On ADP the screen does change: a pane opens over it, asking where to
    // send a code.
    if (job && /(^|\.)adp\.com$/i.test(hostOf(page.url()) ?? "") && (await adpVerify(page, job).catch((e) => { console.log(`    ADP's code step failed: ${String(e?.message ?? e).slice(0, 90)}`); return false; }))) {
      console.log(`    step ${stepNo}: past ADP's code`);
      return { ok: true, rejected: [] };
    }
    console.log(
      `    step ${stepNo}: clicked "${found.words}"${found.enabled ? "" : " (disabled)"} ` +
        `and the screen did not change${errs.length ? ` — rejected ${JSON.stringify(errs)}` : ""}`,
    );
    return { ok: false, rejected: errs };
  }

  console.log(`    step ${stepNo}: advanced with "${found.words}"`);
  return { ok: true, rejected: [] };
}

/**
 * What a Workday widget is for, read from its id rather than its words.
 *
 * "address--countryRegion" is the state box; its label came back as "state
 * state select one required countryr", which matches nothing on purpose.
 */
function stateOf(p) {
  const direct = String(p.state ?? "").trim();
  if (STATE_NAMES[direct.toUpperCase()]) return STATE_NAMES[direct.toUpperCase()];
  const named = Object.values(STATE_NAMES).find((n) => n.toLowerCase() === direct.toLowerCase());
  if (named) return named;

  // The state box does not hold a state. It happened: the applier offered a
  // state dropdown "52 langeveld drive". Look for a real one in the other
  // location fields rather than typing an address into it.
  const hay = [p.state, p.location, p.city, p.address].filter(Boolean).join(" ");
  const byName = Object.values(STATE_NAMES).find((n) => new RegExp(`\\b${n}\\b`, "i").test(hay));
  if (byName) return byName;
  const byCode = hay.toUpperCase().match(/\b([A-Z]{2})\b/);
  if (byCode && STATE_NAMES[byCode[1]]) return STATE_NAMES[byCode[1]];
  return null;
}

function answerFromWidgetId(id, p) {
  const k = String(id ?? "").toLowerCase();
  if (!k) return null;
  if (/countryregion|\bregion\b|\bstate\b|province/.test(k)) return stateOf(p);
  if (/postalcode|postcode|\bzip\b/.test(k)) return p.postal_code || null;
  if (/addressline1|address1|\bstreet\b/.test(k)) return p.address || null;
  if (/\bcity\b|municipality/.test(k)) return p.city || null;
  if (/\bcountry\b/.test(k)) return p.country || "United States of America";
  return null;
}

/**
 * The options of the dropdown that is open right now, scoped to the widget
 * that opened it.
 *
 * Asking the page at large for [role=option] offered a "How did you hear
 * about us?" box the country-code list, and it very nearly clicked it. The
 * button or input names its own popup; failing that, only a VISIBLE list
 * counts, and only one can be open just after we clicked into this field.
 */
async function popupOptions(form, el) {
  const owns =
    (await el.getAttribute("aria-controls").catch(() => null)) ??
    (await el.getAttribute("aria-owns").catch(() => null));

  let handles = [];
  if (owns) {
    const id = String(owns).replace(/["\\]/g, "");
    // Wait for the list to fill, not just to exist.
    //
    // Greenhouse's location box is a react-select that searches as you
    // type: it reported aria-expanded="true" with an EMPTY listbox, because
    // this looked the instant the typing stopped and the results had not
    // come back yet. Everything it then found belonged to a hidden
    // phone-country list of 244 entries sitting elsewhere on the page.
    handles =
      (await until(async () => {
        const found = await form
          .$$(`[id="${id}"] [role=option], [id="${id}"] [data-automation-id="promptOption"]`)
          .catch(() => []);
        return found.length ? found : null;
      }, 4000)) ?? [];
  }

  if (!handles.length) {
    const lists = await form.$$("[role=listbox]").catch(() => []);
    for (const box of lists.reverse()) {
      if (!(await box.isVisible().catch(() => false))) continue;
      handles = await box
        .$$('[role=option], [data-automation-id="promptOption"]')
        .catch(() => []);
      if (handles.length) break;
    }
  }

  // Workday renders prompt options without a listbox around them. Safe only
  // because we have just clicked into this field, which closes any other
  // popup, and because invisible leftovers are excluded.
  if (!handles.length) {
    for (const o of (
      await form.$$('[data-automation-id="promptOption"]').catch(() => [])
    ).slice(0, 60)) {
      if (await o.isVisible().catch(() => false)) handles.push(o);
    }
  }

  // Workday renders each option twice, and one copy is the hidden twin. A
  // click on that one does nothing and looks like a click that worked.
  const out = [];
  const seen = new Set();
  for (const h of handles.slice(0, 80)) {
    if (!(await h.isVisible().catch(() => false))) continue;
    const text = ((await h.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ el: h, text });
  }
  return out;
}

/**
 * One Workday multiselect, found by the question written around it.
 *
 * Looked up afresh on every call — the portal re-renders as it is used, and a
 * handle or a tag from a moment ago may be gone. `mark` tags the widget and
 * says what it holds; `input` and `options` work from the tag.
 */
function workdayWidget(form, label, fallbackId) {
  // The question's own words. "search" and what follows it come from the
  // box's attributes, not from anything written on the page.
  const key = label.toLowerCase().replace(/\bsearch\b.*$/, "").trim().split(/\s+/).slice(0, 4).join(" ");
  const mark = async () =>
    await form
      .evaluate(
        ({ k, id }) => {
          const W = '[data-automation-id="multiselectInputContainer"]';
          let found = null;
          for (const box of document.querySelectorAll(W)) {
            let ctx = box.closest('[data-automation-id^="formField"]');
            if (!ctx) {
              ctx = box.parentElement;
              for (let d = 0; ctx && d < 6; d++, ctx = ctx.parentElement) {
                if ((ctx.innerText ?? "").toLowerCase().includes(k)) break;
              }
            }
            if (ctx && ctx.querySelectorAll(W).length === 1 && (ctx.innerText ?? "").toLowerCase().includes(k)) {
              found = box;
              break;
            }
          }
          if (!found && id) found = document.querySelector(`[id="${id}"]`)?.closest(W) ?? null;
          if (!found) return null;
          document.querySelectorAll("[data-ap-src]").forEach((e) => e.removeAttribute("data-ap-src"));
          found.setAttribute("data-ap-src", "1");
          const field = found.closest('[data-automation-id^="formField"]') ?? found.parentElement ?? found;
          const m = (found.innerText ?? "").match(/(\d+)\s+items?\s+selected/i);
          const pills = field.querySelectorAll('[data-automation-id="selectedItem"]').length;
          const input = found.querySelector("input");
          return {
            n: m ? Number(m[1]) : null,
            pills,
            open: input?.getAttribute("aria-expanded") ?? null,
          };
        },
        { k: key, id: fallbackId ?? null },
      )
      .catch(() => null);
  const held = (st) => Math.max(st?.n ?? 0, st?.pills ?? 0);
  const input = async () => await form.$('[data-ap-src="1"] input').catch(() => null);

  // This widget's own list, and nobody else's.
  //
  // The general reader falls back to "whatever list is showing", which is
  // right for a page with one dropdown and wrong here: Ryder's skills search
  // was handed the field-of-study list from the box above it, and a click
  // meant for a skill landed on "African-American Studies". Workday marks the
  // list that is open for the prompt in use, and the box names the list it
  // controls; a list that is neither is somebody else's.
  const options = async (loose = false) => {
    const el = await input();
    if (!el) return [];
    const controls =
      (await el.getAttribute("aria-controls").catch(() => null)) ??
      (await el.getAttribute("aria-owns").catch(() => null));
    const id = controls ? String(controls).replace(/["\\]/g, "") : null;
    let handles = [];
    for (let wait = 0; wait < 5 && !handles.length; wait++) {
      handles = await form
        .$$('[data-automation-id="activeListContainer"] [role=option], [data-automation-id="activeListContainer"] [data-automation-id="menuItem"]')
        .catch(() => []);
      if (!handles.length && id) {
        handles = await form.$$(`[id="${id}"] [role=option], [id="${id}"] [data-automation-id="promptOption"]`).catch(() => []);
      }
      if (!handles.length) await new Promise((r) => setTimeout(r, 300));
    }
    const out = [];
    const seen = new Set();
    for (const h of handles.slice(0, 80)) {
      if (!(await h.isVisible().catch(() => false))) continue;
      const text = ((await h.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ el: h, text });
    }
    // Asked for loosely — a second-level list, or search results — the
    // general reader may be used when the marked list is not there, but a
    // list of dial codes is never this widget's.
    if (!out.length && loose) {
      const any = await popupOptions(form, el);
      return any.some((o) => /\(\+\d+\)/.test(o.text)) ? [] : any;
    }
    return out;
  };
  return { mark, held, input, options };
}

/** Skills the resume itself names, the ones the posting asks for first. */
function skillTerms(profile, job) {
  const resume = String(job?.tailored_resume || profile?.resume_text || "").toLowerCase();
  const posting = String(job?.description ?? "").toLowerCase();
  const KNOWN = [
    "Customer Service", "Microsoft Excel", "Microsoft Office", "Sales", "Inventory Management", "Scheduling",
    "Vendor Management", "Project Management", "Data Analysis", "Operations Management", "Logistics",
    "Supply Chain", "Team Leadership", "Leadership", "Training", "Budgeting", "Reporting", "Negotiation",
    "Marketing", "Merchandising", "Retail", "Account Management", "Process Improvement", "Quality Assurance",
    "Recruiting", "Payroll", "Bookkeeping", "QuickBooks", "Salesforce", "SQL", "Python", "Data Entry",
    "Problem Solving", "Time Management", "Communication",
  ];
  const has = KNOWN.filter((k) => resume.includes(k.toLowerCase()));
  const wanted = has.filter((k) => posting.includes(k.toLowerCase()));
  const rest = has.filter((k) => !wanted.includes(k));
  const out = [...wanted, ...rest];
  // Something every working adult's resume supports, if it names none of these.
  for (const k of ["Customer Service", "Communication"]) if (!out.includes(k)) out.push(k);
  return out;
}

/**
 * Workday's "Type to Add Skills", required on some tenants.
 *
 * It is a search, and it searches when Enter is pressed: until then it shows
 * "No Items." however exactly the skill is typed, which is where Target
 * stopped a form with every other field filled. Each skill is typed, searched
 * and chosen from what comes back; up to three are added.
 */
async function workdaySkillsPrompt(form, page, label, terms) {
  const w = workdayWidget(form, label, "skills--skills");
  const trace = [];
  await closePopups(page, form);
  let st = await w.mark();
  if (!st) return null;
  let have = w.held(st);
  if (have > 0) return have;
  const real = (o) => o.filter((x) => x.text && !/^no (items|results|matches|options)\b/i.test(x.text));

  let misses = 0;
  for (const term of terms.slice(0, 6)) {
    if (have >= 3) break;
    // One skill satisfies a required box; two searches that add nothing
    // after that are time better spent on the rest of the form.
    if (have >= 1 && misses >= 2) break;
    const box = await w.input();
    if (!box) break;
    await box.click({ timeout: 3000 }).catch(() => box.click({ force: true, timeout: 3000 }).catch(() => {}));
    await box.fill("", { timeout: 3000 }).catch(() => {});
    await box.type(term, { delay: 35 }).catch(() => {});
    await box.press("Enter").catch(() => {});

    let found = [];
    for (let i = 0; i < 7 && !found.length; i++) {
      await page.waitForTimeout(600);
      st = await w.mark();
      if (w.held(st) > have) break; // a single match is taken outright
      found = real(await w.options(true));
    }
    if (w.held(st) > have) {
      have = w.held(st);
      trace.push(`"${term}" taken on Enter`);
      continue;
    }
    if (!found.length) {
      misses++;
      trace.push(`"${term}": nothing found`);
      continue;
    }
    // Only a result that is about the skill searched for. "Whatever came
    // back first" is how a click meant for a skill reached another list.
    const t = norm(term);
    const words = t.split(" ").filter((x) => x.length >= 4);
    const pick =
      found.find((o) => norm(o.text) === t) ??
      found.find((o) => norm(o.text).startsWith(t)) ??
      found.find((o) => words.length > 0 && words.every((x) => norm(o.text).includes(x))) ??
      null;
    if (!pick) {
      misses++;
      trace.push(`"${term}": ${found.length} result(s), none about it`);
      continue;
    }
    const inner = (await pick.el.$('[data-automation-id="promptOption"]').catch(() => null)) ?? pick.el;
    await inner.click({ timeout: 3000 }).catch(() => inner.click({ force: true, timeout: 3000 }).catch(() => {}));
    await page.waitForTimeout(900);
    st = await w.mark();
    if (w.held(st) <= have) {
      // The row took the click and the box did not: tick its checkbox.
      const tick = await pick.el.$('input[type=checkbox], [role=checkbox], [data-automation-id="checkboxPanel"]').catch(() => null);
      if (tick) await tick.click({ force: true, timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(800);
      st = await w.mark();
    }
    trace.push(`"${term}" -> "${pick.text.slice(0, 24)}" of ${found.length}: n=${st?.n},pills=${st?.pills}`);
    have = Math.max(have, w.held(st));
  }
  await closePopups(page, form);
  st = await w.mark();
  console.log(`    skills trace: ${trace.join(" > ").slice(0, 900)} => ${w.held(st)} held`);
  return w.held(st);
}

/**
 * Workday's field-of-study search: several hundred subjects, shown only once
 * a word is searched for. Each meaningful word of the resume's subject is
 * searched in turn and the closest offered subject taken.
 */
async function workdayStudyPrompt(form, page, label, want) {
  const w = workdayWidget(form, label, null);
  await closePopups(page, form);
  let st = await w.mark();
  if (!st) return null;
  const trace = [];
  const words = String(want)
    .split(/[^A-Za-z]+/)
    .filter((x) => x.length > 2 && !/^(studies|study|general|science|sciences|arts|and|the)$/i.test(x));
  const about = (text) => words.some((x) => new RegExp(`\\b${x}`, "i").test(text));
  if (w.held(st) > 0) {
    // A subject already in the box stays only if it is the resume's. One
    // attempt, finding nothing under the resume's own words, fell back to
    // "Business" and took the first result — "Agricultural Business" — which
    // is a degree nobody holds, saved in a draft.
    const sitting = await form
      .evaluate(() => {
        const box = document.querySelector('[data-ap-src="1"]');
        const field = box?.closest('[data-automation-id^="formField"]') ?? box?.parentElement ?? box;
        return Array.from(field?.querySelectorAll('[data-automation-id="selectedItem"]') ?? []).map((e) => (e.innerText || "").trim()).filter(Boolean);
      })
      .catch(() => []);
    if (!sitting.length || sitting.every(about)) return w.held(st);
    trace.push(`held ${JSON.stringify(sitting.map((t) => t.slice(0, 30)))} is not the resume's; removing`);
    for (let i = 0; i < 3 && w.held(st) > 0; i++) {
      const x = await form.$('[data-ap-src="1"] [data-automation-id="DELETE_charm"]').catch(() => null);
      if (x) await x.click({ timeout: 3000 }).catch(() => x.click({ force: true, timeout: 3000 }).catch(() => {}));
      else {
        const b = await w.input();
        if (b) { await b.click({ force: true, timeout: 3000 }).catch(() => {}); await page.keyboard.press("Backspace").catch(() => {}); }
      }
      await page.waitForTimeout(700);
      st = await w.mark();
    }
    if (w.held(st) > 0) { console.log(`    skills trace: study ${trace.join(" > ")} — could not remove`); return 0; }
  }
  // The resume's own words, then the nearest names for the same subject.
  // Never a subject merely because the list had one.
  const kin = /law|justice|legal|crimin/i.test(want) ? ["Criminal Justice", "Criminology", "Legal Studies", "Pre-Law"] : [];
  for (const term of [...words.reverse(), ...kin]) {
    const box = await w.input();
    if (!box) break;
    await box.click({ timeout: 3000 }).catch(() => box.click({ force: true, timeout: 3000 }).catch(() => {}));
    await box.fill("", { timeout: 3000 }).catch(() => {});
    await box.type(term, { delay: 35 }).catch(() => {});
    await box.press("Enter").catch(() => {});
    let found = [];
    for (let i = 0; i < 6 && !found.length; i++) {
      await page.waitForTimeout(600);
      st = await w.mark();
      if (w.held(st) > 0) break;
      found = (await w.options(true)).filter((o) => o.text && !/^no (items|results|matches)/i.test(o.text) && new RegExp(`\\b${term.split(" ")[0]}`, "i").test(o.text));
    }
    if (w.held(st) > 0) { trace.push(`"${term}" taken on Enter`); break; }
    if (!found.length) { trace.push(`"${term}": nothing`); continue; }
    // Shortest first: "Law" before "Law Enforcement Administration".
    const pick = bestOption(found, want, label) ?? [...found].sort((x, y) => x.text.length - y.text.length)[0];
    const inner = (await pick.el.$('[data-automation-id="promptOption"]').catch(() => null)) ?? pick.el;
    await inner.click({ timeout: 3000 }).catch(() => inner.click({ force: true, timeout: 3000 }).catch(() => {}));
    await page.waitForTimeout(900);
    st = await w.mark();
    trace.push(`"${term}" -> "${pick.text.slice(0, 26)}": ${w.held(st)} held`);
    if (w.held(st) > 0) break;
  }
  await closePopups(page, form);
  console.log(`    skills trace: study ${trace.join(" > ").slice(0, 600)}`);
  return w.held(await w.mark());
}

/**
 * Workday's "How did you hear about us?" prompt, handled on its own terms.
 *
 * It is the one field that has stopped finished applications at Target,
 * Johnson & Johnson, Live Nation and Xylem, and the general combobox code has
 * failed at it six different ways while reporting almost nothing. This walks
 * the prompt the way a person does — open it, choose, go one level down if it
 * turns out to be a folder — checks what the widget holds after every single
 * action, and writes the whole sequence to the log as one line, so a failure
 * says where it failed.
 *
 * Returns how many values the widget holds at the end.
 */
async function workdaySourcePrompt(form, page, label, want, company = "") {
  const trace = [];
  const { mark, held, input, options } = workdayWidget(form, label, "source--source");
  const names = (o) => o.map((x) => x.text).filter(Boolean);
  const step = async (what) => {
    const st = await mark();
    trace.push(`${what}:${st ? `n=${st.n},pills=${st.pills},open=${st.open}` : "widget gone"}`);
    return st;
  };
  const finish = (n) => {
    console.log(`    source trace: ${trace.join(" > ").slice(0, 1100)}`);
    return n;
  };

  let st = await step("start");
  if (!st) return finish(null);
  if (held(st) > 0) {
    // Something is already chosen — by an earlier attempt, saved in the
    // portal's draft. Keep it only if it is an answer this would give: one
    // attempt chose an agency, and a draft remembers.
    const sitting = await form
      .evaluate(() => {
        const box = document.querySelector('[data-ap-src="1"]');
        const field = box?.closest('[data-automation-id^="formField"]') ?? box?.parentElement ?? box;
        return Array.from(field?.querySelectorAll('[data-automation-id="selectedItem"]') ?? [])
          .map((e) => (e.innerText || "").replace(/\s+/g, " ").trim())
          .filter(Boolean);
      })
      .catch(() => []);
    const wrong = sitting.filter((t) => NEVER_SOURCE.test(t) || !SOURCE_OURS.test(t));
    trace.push(`holds ${JSON.stringify(sitting.map((t) => t.slice(0, 40)))}`);
    if (!sitting.length || !wrong.length) return finish(held(st));
    trace.push(`held ${JSON.stringify(sitting.map((t) => t.slice(0, 30)))} is not ours; removing`);
    for (let i = 0; i < 4 && held(st) > 0; i++) {
      const x = await form
        .$('[data-ap-src="1"] [data-automation-id="DELETE_charm"], [data-ap-src="1"] [data-automation-id="selectedItem"] [role=button]')
        .catch(() => null);
      if (x) await x.click({ timeout: 3000 }).catch(() => x.click({ force: true, timeout: 3000 }).catch(() => {}));
      else {
        const b = await input();
        if (b) {
          await b.click({ force: true, timeout: 3000 }).catch(() => {});
          await page.keyboard.press("Backspace").catch(() => {});
        }
      }
      await page.waitForTimeout(700);
      st = await mark();
    }
    st = await step("after removing");
    // Could not be removed: say so, and do not call the field answered.
    if (held(st) > 0) return finish(0);
  }
  await closePopups(page, form);

  // Open it.
  let box = await input();
  if (!box) return finish(null);
  await box.fill("", { timeout: 3000 }).catch(() => {});
  await box.click({ timeout: 4000 }).catch(() => box.click({ force: true, timeout: 4000 }).catch(() => {}));
  await page.waitForTimeout(1200);
  let offered = await options();
  if (!offered.length) {
    const icon = await form
      .$('[data-ap-src="1"] [data-automation-id="promptIcon"], [data-ap-src="1"] [data-automation-id="promptSearchButton"]')
      .catch(() => null);
    if (icon) await icon.click({ timeout: 3000 }).catch(() => icon.click({ force: true, timeout: 3000 }).catch(() => {}));
    await page.waitForTimeout(1200);
    offered = await options();
    trace.push(`icon:${offered.length} opts`);
  }
  // A list that is not marked as this prompt's is used only if it plainly
  // holds an answer to this question.
  if (!offered.length) {
    const any = await options(true);
    if (any.length && bestOption(any, want, label)) {
      offered = any;
      trace.push("unmarked list");
    }
  }
  trace.push(`opened:${JSON.stringify(names(offered).slice(0, 6))}`);

  let lastHit = null;
  for (let depth = 0; depth < 3 && offered.length; depth++) {
    // Dial codes are the country list, not sources.
    if (offered.some((o) => /\(\+\d+\)/.test(o.text))) {
      trace.push("that is the phone-code list; not choosing from it");
      break;
    }
    const hit = chooseSource(offered, want, label, company);
    if (!hit) {
      trace.push(`nothing true to choose in ${JSON.stringify(names(offered).slice(0, 6))}`);
      break;
    }
    lastHit = hit.text;
    const before = names(offered).join("|");

    // Each way of choosing, in turn, stopping at the first that changes
    // anything: a value held, or a different list (a folder opened).
    const ways = [
      ["click", async () => {
        const inner = (await hit.el.$('[data-automation-id="promptOption"]').catch(() => null)) ?? hit.el;
        await inner.click({ timeout: 3000 });
      }],
      ["radio", async () => {
        const r = await hit.el
          .$('input[type=radio], input[type=checkbox], [role=radio], [role=checkbox], [data-automation-id="radioBtn"], [data-automation-id="checkboxPanel"]')
          .catch(() => null);
        if (!r) throw new Error("none");
        await r.click({ force: true, timeout: 3000 });
      }],
      ["mouse", async () => {
        const b = await hit.el.boundingBox();
        if (!b) throw new Error("no box");
        await page.mouse.click(b.x + Math.min(b.width / 2, 60), b.y + b.height / 2);
      }],
      ["enter", async () => {
        await hit.el.focus().catch(() => {});
        await page.keyboard.press("Enter");
      }],
      ["row", async () => {
        const row = await hit.el.evaluateHandle((n) => n.closest('[role=option], [data-automation-id="menuItem"]') ?? n);
        await row.asElement().click({ force: true, timeout: 3000 });
      }],
    ];

    let moved = false;
    for (const [name, act] of ways) {
      const err = await act().then(() => null).catch((e) => String(e?.message ?? e).split("\n")[0].slice(0, 40));
      await page.waitForTimeout(1000);
      st = await mark();
      const now = await options(true);
      const changed = names(now).join("|") !== before;
      trace.push(
        `d${depth} ${name} "${hit.text.slice(0, 22)}"${err ? ` ERR ${err}` : ""}:` +
          `${st ? `n=${st.n},pills=${st.pills}` : "gone"},${now.length ? (changed ? `list->${JSON.stringify(names(now).slice(0, 5))}` : "same list") : "list closed"}`,
      );
      if (held(st) > 0) return finish(held(st));
      if (changed && now.length) { offered = now; moved = true; break; }
      // Closed with nothing held: reopen before trying the next way.
      if (!now.length) {
        box = await input();
        if (box) await box.click({ timeout: 3000 }).catch(() => box.click({ force: true, timeout: 3000 }).catch(() => {}));
        await page.waitForTimeout(1000);
        const again = await options(depth > 0);
        if (!again.length) break;
        const same = again.find((o) => o.text === hit.text);
        if (!same) { offered = again; moved = true; break; }
        hit.el = same.el;
      }
    }
    if (!moved) break;
  }

  // Last: search for it. Workday searches on Enter and takes a single match.
  box = await input();
  if (box && lastHit) {
    await box.click({ force: true, timeout: 3000 }).catch(() => {});
    await box.fill("", { timeout: 3000 }).catch(() => {});
    await box.type(lastHit, { delay: 40 }).catch(() => {});
    await box.press("Enter").catch(() => {});
    await page.waitForTimeout(2200);
    st = await step(`typed "${lastHit.slice(0, 20)}"+Enter`);
    if (held(st) > 0) return finish(held(st));
    const found = await options(true);
    trace.push(`results:${JSON.stringify(names(found).slice(0, 5))}`);
    if (found.length) {
      const pick = chooseSource(found, want, label, company);
      if (!pick) return finish(held(await mark()));
      const inner = (await pick.el.$('[data-automation-id="promptOption"]').catch(() => null)) ?? pick.el;
      await inner.click({ timeout: 3000 }).catch(() => inner.click({ force: true, timeout: 3000 }).catch(() => {}));
      await page.waitForTimeout(1200);
      st = await step(`clicked result "${pick.text.slice(0, 20)}"`);
      if (held(st) > 0) return finish(held(st));
    }
  }

  // Nothing worked: what the open prompt is made of, structure only.
  const skeleton = await form
    .evaluate(() => {
      const shown = (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const first = Array.from(document.querySelectorAll('[data-automation-id="promptOption"], [role=option]')).find(shown);
      let root = first;
      for (let d = 0; root?.parentElement && d < 5; d++) root = root.parentElement;
      const widget = document.querySelector('[data-ap-src="1"]');
      const draw = (e, depth) => {
        if (!e || depth > 7) return "";
        const a = ["data-automation-id", "role", "aria-selected", "aria-checked", "aria-expanded", "aria-haspopup", "type", "tabindex"]
          .map((k) => (e.getAttribute(k) !== null ? `${k.replace("data-automation-", "").replace("aria-", "")}=${e.getAttribute(k)}` : null))
          .filter(Boolean)
          .join(",");
        const kids = Array.from(e.children).filter(shown).slice(0, 3).map((c) => draw(c, depth + 1)).join("");
        return `<${e.tagName.toLowerCase()}${a ? " " + a : ""}>${kids}`;
      };
      return { widget: draw(widget, 0).slice(0, 500), popup: root ? draw(root, 0).slice(0, 700) : null };
    })
    .catch(() => null);
  console.log(`    source prompt skeleton: ${JSON.stringify(skeleton)}`);
  await page.keyboard.press("Escape").catch(() => {});
  return finish(held(await mark()));
}


// How employers word "I found you on your own website". No two agree, and
// the answer has to be one of the options actually on offer.
const SOURCE_PREFS = [
  /company (career )?(web)?site|career site|corporate (web)?site|company website/i,
  // Datadog's list has no "website" in it at all, and the next rule down took
  // "LinkedIn (Job Posting)" for the words "job posting" — naming a source
  // these applications did not come from. They come from the careers page.
  /careers? ?(page|site|portal|web)|company careers|our (web)?site/i,
  /^(company|employer)\b/i,
  // "BMS Website" is how Bristol Myers Squibb words it, and no list of
  // company names can be written in advance — match the word itself.
  /\bweb ?site\b/i,
  // Capital One's whole list is events, recruiters, agencies — and "Internet".
  /^internet$|\bonline\b|\binternet search\b|company web/i,
  // "Job Sites" is the heading over the online boards on some Workday lists
  // ("Advertisement, Career Fair, Contractor, Email, Job Sites, Professional
  // Organization"): the employer's own careers site is one of them, and inside
  // it the rules above choose that site first. Nothing matched "sites", and
  // a required field stayed empty on 30 tries (28 Nov).
  // Inside a heading of named boards ("Glassdoor, Google, Indeed, Other Job
  // Site"), the one that is true: these postings came from the employer's
  // own site, which is none of the named ones (28 Nov: "Google" was taken).
  /^other (job |online |web ?)?(sites?|boards?|websites?|sources?)$/i,
  /job (boards?|postings?|search|sites?)|search engine|google/i,
  /linkedin|indeed/i,
  /\bother\b/i,
];

// What "how did you hear about us" may never be answered with. These
// applications come from the employer's own careers site; an agency, a
// referral, an event or an advertisement is a statement about how the
// applicant arrived that is simply not true — and an agency named on an
// application can be owed a fee for it.
const NEVER_SOURCE =
  /agenc|recruit|staffing|headhunt|search firm|referr|employee|colleague|friend|relative|family|\bevents?\b|\bfair\b|campus|universit|college|school|alumni|military|veteran|\bunion\b|vendor|rehire|internal|contingent|conference|association|radio|newspaper|television|\btv\b|billboard|signage|\bprint\b|magazine|direct mail|e-?mail|\btext\b/i;

// A source already sitting in the box is kept only if it is one of ours.
const SOURCE_OURS =
  /career|web ?site|\.com\b|\.jobs\b|\.org\b|corporate|company|internet|online|job ?(board|site|posting)s?|search engine|google|linkedin|indeed|\bother\b/i;

/**
 * The option to answer a source question with, or null when the list holds
 * nothing true to say. Never "whatever comes first": Prudential's list opens
 * on "Recruiting Agency" and "Source", and the first of those leads to a
 * directory of agencies.
 */
function chooseSource(offered, want, label, company = "") {
  const ok = offered.filter((o) => !NEVER_SOURCE.test(o.text));
  if (!ok.length) return null;
  const hit = bestOption(ok, want, label);
  if (hit && !NEVER_SOURCE.test(hit.text)) return hit;
  // A folder that only holds the real list.
  const folder = ok.find((o) => /^(sources?|other sources?|general|all sources?)$/i.test(o.text.trim()));
  if (folder) return folder;
  // The employer's own name, offered beside "Advertising" and "Job Fair":
  // that is the folder for its own careers site, which is where this
  // posting was found.
  const plain = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const co = plain(company).replace(/\b(inc|llc|corp|corporation|company|co|ltd|group|holdings|the)\b/g, " ").replace(/\s+/g, " ").trim();
  if (co.length >= 3) {
    const own = ok.find((o) => {
      const t = plain(o.text);
      return t.length >= 3 && (t === co || `${co} `.startsWith(`${t} `) || `${t} `.startsWith(`${co} `));
    });
    if (own) return own;
  }
  // One thing left that is not ruled out: under "Company Web Site" the only
  // entry is the site's own address, whatever it is called.
  return ok.length === 1 ? ok[0] : null;
}

/** Is there a captcha a person would have to operate, in any frame? */
/**
 * A yes or no for a question nothing on file answers.
 *
 * The owner's instruction is that no question waits for them: answers come
 * from the resume, and where the resume cannot say, from what an applicant
 * for this job would ordinarily answer. So this is tried last — after the
 * profile, every saved answer and the resume readers — and every answer it
 * gives is printed as assumed, so none of them is silent. Anything saved in
 * the panel overrides it.
 *
 * Self-identification is never answered here; that is declined elsewhere.
 */
/**
 * "At least N years of X", from the record. The years on file are years of
 * all work, never years of X: five years in all says nothing of five years
 * in nursing. So: fewer years in all than asked is a No (a stated fact);
 * a question about work in general is answered from the years on file;
 * one about a kind of work with no number ("previous experience conducting
 * sales calls") is a Yes where the resume shows it; anything else is the
 * person's to answer, and nothing is said on their behalf.
 */
function yearsAnswer(need, subject, shown, p) {
  const raw = p?.years_experience;
  const years = raw === null || raw === undefined || String(raw).trim() === "" || Number.isNaN(Number(raw)) ? null : Number(raw);
  const words = String(subject ?? "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const general = words.every((w) => /^(total|overall|work|working|professional|paid|full|time|of|experience|employment|career|in)$/.test(w));
  if (need > 0 && years !== null && years < need) return "No";
  if (general) return need > 0 && years !== null ? "Yes" : null;
  if (need === 0) return shown ? "Yes" : null;
  return null;
}

/** A question about holding a student or exchange-visitor status (F-1, J-1). */
const STUDENT_STATUS = /\b[fj]-?1\b[^?]{0,60}\bstatus\b|\bstatus\b[^?]{0,30}\b[fj]-?1\b|\b(student|exchange visitor) visa\b|\b[fj]-?1 (visa|student)\b/i;

function defaultYesNo(label, p) {
  // The record speaks against a weaker answer here (knowledge.mjs): a licence
  // the resume shows expired, two conditions in one it cannot settle.
  if (knowledgeBlocks(label, knowCtx(p))) return null;
  const l = String(label ?? "").toLowerCase().replace(/\s+/g, " ");
  const resume = String(p?.resume_text ?? "").toLowerCase();
  // Two notices are worded as statements and still want a Yes or a No.
  const STATED = /public accounting firm|immigration reform and control act|employees work a variety of (days|shifts|hours)|^(travel (domestically|internationally)|work a flexible schedule|consider part.time work)$/;
  if (!/\?|^(are|do|does|did|have|has|can|will|would|is|were) /.test(l) && !STATED.test(l)) return null;
  if (/\b(race|ethnic|gender|sex|veteran|disabilit|hispanic|latin|religion|orientation|pronoun)/.test(l)) return null;
  if (STUDENT_STATUS.test(l)) return null; // a person's own immigration status is never assumed
  // A question that asks when, what, which or how is not answered Yes:
  // "Which shifts are you available to work?" and "When are you available
  // to start?" were.
  if (/^\s*(when|what|which|where|how|why|who|whom|whose)\b/.test(l)) return null;
  // Two questions in one ("Are you 18 or older and able to lift 50 lbs?")
  // are weighed one condition at a time (screening.mjs, in answerQuestion);
  // nothing here answers them from one of the two.
  if (isCompound(l)) return null;
  // "In accordance with the Immigration Reform and Control Act… you will be
  // asked to provide proof of identity and eligibility to work." Whether
  // that can be done, which follows from being authorized to work: a Yes
  // on file, not merely the absence of a No.
  if (/immigration reform and control act/.test(l) && /proof|document|verif|eligib/.test(l)) {
    return /^(yes|y|true)$/i.test(String(p?.work_authorized ?? p?.authorized_to_work ?? "").trim()) ? "Yes" : null;
  }

  // Read off the resume where it can be.
  // Not where a number of years is asked: the resume naming the work says
  // nothing of how long, and the rules for years below decide those.
  if (/familiar with|experience (with|in|using)|knowledge of|proficien|worked with|have you used/.test(l) && !/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\+?\s*(or more\s+)?(years?|yrs)\b/.test(l)) {
    const subject = l.match(/(?:familiar with|experience (?:with|in|using)|knowledge of|proficient (?:in|with)|worked with|have you used)\s+([a-z0-9 .+#/&-]{2,40})/)?.[1] ?? "";
    const words = subject.split(/[^a-z0-9+#]+/).filter((w) => w.length > 2 && !/^(the|and|regulations?|requirements?|compliance|software|tools?|systems?)$/.test(w));
    // Every word of what is asked about on the resume is a yes; one word of
    // several was ("Example Ledger Cloud" on a resume that says "Example
    // Ledger Desktop"). A resume that does not name it is the person's to answer: a
    // No there turns away somebody who has it and did not write it down.
    if (words.length) return words.every((w) => new RegExp(`\\b${w.replace(/[+#]/g, "\\$&")}\\b`).test(resume)) ? "Yes" : null;
  }
  // A resume that shows a business of the person's own running now says
  // yes; one that does not says no only where the person said it lists
  // every employer and is up to date (factgate.mjs resume_complete).
  const complete = p?.statements?.resume_complete === "Yes";
  if (/second job|outside (business|employment|activit)|other employment|moonlight/.test(l)) {
    return /\b(owner|founder|self-employed|freelance)\b[^\n]{0,80}\b(present|current)\b/.test(resume) ? "Yes" : complete ? "No" : null;
  }

  // "Are you currently, or have you been, a contractor with Target?" Work
  // for the employer: from the resume, where the person said it lists
  // every employer (statementAnswer, in answerQuestion); never assumed.
  if (/\b(contractor|contingent worker|consultant|temporary worker|temp worker|agency worker|vendor)\b[^?]{0,40}\b(with|for|at)\b/.test(l) && /\b(are you|have you|were you)\b/.test(l)) {
    return null;
  }
  // "As a Ryder employee, would you have your own business or work for
  // another company?" The resume shows whether one is being run now.
  if (/your own business|work for another (company|employer|organi[sz]ation)|another job|other (job|employer)s?\b|outside of [a-z0-9&' .-]{2,30} while/.test(l)) {
    return /\b(owner|founder|co-founder|self-employed|freelance|proprietor)\b[^\n]{0,80}\b(present|current)\b/.test(resume) ? "Yes" : complete ? "No" : null;
  }
  // An opt-in to a messaging app the owner may not use is not consent
  // anyone gave: no, and the application goes on by email and phone.
  if (/opt[- ]?in\b[^?]{0,40}\b(whatsapp|telegram|wechat|viber|line)\b|\b(whatsapp|telegram|wechat)\b[^?]{0,30}\b(messages|updates|communication)/.test(l)) return "No";
  // "May we text your mobile phone?" About the application; being reachable
  // is the point of having applied.
  if (/\b(may|can) we (text|sms|message|contact you (by|via) text)|receive (text|sms) messages|text message[^?]{0,40}(about|regarding)[^?]{0,30}(application|interview|job|opportunit)/.test(l)) {
    return "Yes";
  }
  // "Do you possess a bachelor's degree or equivalent professional experience?"
  // And "Have you completed the following level of education: Bachelor's
  // Degree?", which puts more words between the two.
  if (/\b(possess|have|hold|earned|completed)\b[^?]{0,60}\b(bachelor|associate|master|high school|college|university|ged)\b/.test(l)) {
    // What the resume shows, or what the owner entered as their level; with
    // neither, nothing is known (it used to be taken as a high school
    // diploma, and a "Do you have a high school diploma?" answered Yes).
    const shown = `${resume} ${String(p?.education_level ?? "").toLowerCase()}`;
    const level = /\bmaster|\bm\.?b\.?a\b|\bph\.?d|\bdoctor/.test(shown) ? 4 : /\bbachelor|\bb\.?[as]\.?\b/.test(shown) ? 3 : /\bassociate/.test(shown) ? 2 : /\bhigh school|\bged\b|\bdiploma\b|\bsecondary school/.test(shown) ? 1 : 0;
    const asked = /\bmaster/.test(l) ? 4 : /\bbachelor|college|university/.test(l) ? 3 : /\bassociate/.test(l) ? 2 : 1;
    const experienced = /equivalent[^?]{0,30}experience/.test(l) && Number(p?.years_experience ?? 0) >= 4;
    // A degree in something ("Bachelor's in Nursing", "Master's degree in
    // Social Work") is not any degree at that level: a yes only where the
    // resume names the field too.
    const field = (l.match(/\b(?:bachelor|associate|master|degree|diploma)\w*(?:'?s)?(?: degree)?(?: of (?:science|arts|business administration))? in (?:the field of )?([a-z][a-z &/,-]{2,60})/)?.[1] ?? "")
      .replace(/\b(or|and)\b.*$/, "").replace(/[^a-z ]+/g, " ").trim();
    const fieldWords = field.split(/\s+/).filter((w) => w.length > 2 && !/^(the|any|related|relevant|similar|field|area|discipline|equivalent)$/.test(w));
    if (experienced) return "Yes";
    if (!level) return null;
    if (level < asked) return "No";
    if (fieldWords.length && !fieldWords.every((w) => resume.includes(w))) return null;
    return "Yes";
  }
  // "Do you have at least 5 years of experience?" asks about work in
  // general, and the years on file are that (yearsAnswer).
  {
    const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const m = l.replace(/\s*\(\d+\)/g, "").match(/\b(?:minimum of|at least|more than|have)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(\+|or more)?\s*years?(?:'|s')?\s+(?:of\s+)?((?:total |overall |professional |paid |full[- ]time )*(?:work |working )?)experience\s*(?:in total|total|overall)?\s*\??\s*$/);
    if (m) return yearsAnswer((Number(m[1]) || WORDS[m[1]] || 0) + (/\bmore than \S+ years?\b/.test(l) ? 1 : 0), m[3], true, p);
  }
  // "Do you have a minimum of five years of foodservice sales experience?"
  // The years come from the profile and the kind of work from the resume;
  // both have to be there, and the years on file are of all work, not of
  // this kind (yearsAnswer).
  {
    const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const m = l.match(/\b(?:minimum of|at least|have)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\+?\s*(?:or more\s+)?years?(?:'| of)?\s+(?:of\s+)?([a-z0-9 /&,-]{3,60}?)\s+experience\b/);
    if (m) {
      const need = Number(m[1]) || WORDS[m[1]] || 0;
      const subject = m[2].split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !/^(related|relevant|professional|progressive|prior|previous|direct|experience|work|working|with|years?)$/.test(w));
      const shows = (w) =>
        /^supervis|^manag|^leader/.test(w)
          ? /\b(supervis\w*|manag\w*|owner|led|lead|director)\b/.test(resume)
          : resume.includes(w.replace(/(ing|s)$/, ""));
      return yearsAnswer(need, m[2], subject.every(shows), p);
    }
  }
  // "Do you have at least one (1) year of experience in outside sales?" and
  // "Do you have previous work experience conducting sales calls?" The same
  // question with the kind of work named after the word rather than before
  // it. Kept beside the rule above, which is left as it was.
  {
    const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const plain = l.replace(/\s*\(\d+\)/g, "");
    const m =
      plain.match(/\b(?:minimum of|at least|have)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\+?\s*(?:or more\s+)?years?(?:'|s')?\s+(?:of\s+)?(?:[a-z-]+\s+){0,2}experience\s+(?:in|with|of|as|doing|working|selling|managing|using|[a-z]+ing)?\s*([^?.]{3,120})/) ??
      plain.match(/\b(?:do you have|have you had|have you)\s+(?:any\s+)?()(?:previous|prior|past)\s+(?:work\s+|working\s+)?experience\s+([^?.]{3,120})/);
    if (m) {
      const need = Number(m[1]) || WORDS[m[1]] || 0;
      const STOP = /^(related|relevant|professional|progressive|prior|previous|direct|experience|work|working|with|years?|that|this|such|similar|environment|setting|role|position|industry|field|within|other|from|have|your|their|about|and\/or)$/;
      const subject = m[2].split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.test(w));
      const shows = (w) =>
        /^supervis|^manag|^leader/.test(w)
          ? /\b(supervis\w*|manag\w*|owner|led|lead|director)\b/.test(resume)
          : resume.includes(w.replace(/(ing|s)$/, ""));
      if (subject.length) {
        const hits = subject.filter(shows).length;
        return yearsAnswer(need, m[2], hits * 2 >= subject.length, p);
      }
    }
  }
  // "Do you have 2 or more years managing a book of B2B customers?" and
  // "…5 or more years in account management, strategic accounts or customer
  // success?" The same question again with the word "experience" left out.
  // Kept beside the two rules above, which are left as they were.
  {
    const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const plain = l.replace(/\s*\(\d+\)/g, "");
    const m = plain.match(/\b(?:do you have|have you (?:had|spent)|with)\s+(?:a minimum of |at least |more than )?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\+?\s*(?:or more\s+)?years?\s+(?:of\s+)?(?:in|as|[a-z]+ing)\s+([^?.]{3,160})/);
    if (m) {
      const need = Number(m[1]) || WORDS[m[1]] || 0;
      const STOP = /^(related|relevant|professional|progressive|prior|previous|direct|experience|work|working|with|years?|that|this|such|similar|environment|setting|role|position|industry|field|within|other|from|have|your|their|about|and\/or|owned|carrying|number|book)$/;
      const subject = m[2].split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !STOP.test(w));
      const shows = (w) =>
        /^supervis|^manag|^leader/.test(w)
          ? /\b(supervis\w*|manag\w*|owner|led|lead|director)\b/.test(resume)
          : resume.includes(w.replace(/(ing|s)$/, ""));
      if (subject.length) {
        const hits = subject.filter(shows).length;
        return yearsAnswer(need, m[2], hits * 2 >= subject.length, p);
      }
    }
  }
  // Auditor independence: "employed with a public accounting firm that has
  // dealings with TD Bank", of the applicant or their family.
  // It asks of the person's family too, which nothing on file says: a yes
  // where the resume shows such a firm, otherwise the person's to answer.
  if (/public accounting firm|external auditor|audit firm/.test(l)) {
    return /\b(deloitte|pwc|pricewaterhouse|ernst|kpmg|public accounting)\b/.test(resume) ? "Yes" : null;
  }
  // "Do you reside in the same household with someone employed at Lowe's?"
  // The person's to say (answered "No" for everybody until 29 Nov).
  if (/same household|household member|live with (someone|anyone)/.test(l)) return null;
  // "…may be asked to submit to a screening test to detect the presence of…"
  // From the answer on file to "can you pass a background check", which
  // the panel asks of everyone; never assumed without one.
  if (/screening test|submit to a (drug|screening)|pre-?employment (drug|screen)/.test(l)) {
    return /^(yes|y|true)$/i.test(String(p?.can_background_check ?? "").trim()) ? "Yes" : /^(no|n|false)$/i.test(String(p?.can_background_check ?? "").trim()) ? "No" : null;
  }
  // The tax-credit questionnaire some employers offer before an application.
  // Optional, about the employer's taxes, and it leads off the form.
  // Declining to take the optional survey claims nothing; a question from
  // inside it (benefits received, a period out of work) is the person's.
  if (/work opportunity tax credit|\bwotc\b/.test(l)) {
    return /\b(would you like|do you (want|wish)|willing|participate|complete|take|fill out|proceed|opt)\b/.test(l) ? "No" : null;
  }
  // "Answer Yes if you have personally participated in any type of service
  // for Prudential…": prior work for the employer, by another name.
  if (/\b(participated in|performed|provided|rendered)\b[^?]{0,30}\bservices?\b[^?]{0,10}\b(for|to)\b/.test(l)) {
    return null;
  }
  // "Are you currently a Ryder employee?" The resume says who the employer is.
  {
    const m = l.match(/are you (?:currently |presently |now )?(?:a|an) (?:current |active )?([a-z0-9&.' -]{2,40}?) (?:employee|associate|team member|contractor|contingent worker|intern)\b/);
    if (m) {
      const name = m[1].trim().split(/\s+/)[0] ?? "";
      const current = new RegExp(`${name.replace(/[^a-z0-9]/g, ".")}[^\\n]{0,80}\\b(present|current)\\b`).test(resume);
      // A job there running to now on the resume says yes; nothing else
      // says no (statementAnswer, in answerQuestion, for a complete resume).
      return name.length > 2 && current ? "Yes" : null;
    }
  }
  // The Open Payments question: is the applicant a practising clinician.
  // A licence the resume does not name is the person's to answer.
  if (/licensed (physician|health ?care)/.test(l)) {
    return /\b(physician|registered nurse|nurse practitioner|pharmacist|dentist|doctor of (medicine|osteopath\w*)|physician assistant)\b/.test(resume) ? "Yes" : null;
  }
  if (/medicare and medicaid|open payments|sunshine act|health ?care (professional|provider|practitioner)/.test(l)) {
    return /\b(physician|registered nurse|nurse practitioner|pharmacist|dentist|doctor of (medicine|osteopath\w*)|physician assistant)\b/.test(resume) ? "Yes" : complete ? "No" : null;
  }
  // "Do you have any agreement that would restrict you from working here?"
  // The person's own statement (restrictive_agreement, in answerQuestion),
  // or theirs to answer: answered "No" for everybody until 29 Nov.
  if (/\bany (agreements?|contracts?|obligations?|restrictions?) (that|which|with)\b|restrict(s|ed|ing)? (you|your)\b|prevent you from|prohibit you from/.test(l)) {
    return null;
  }
  // "Are you a career returner?" — someone back from a multi-year break.
  // The person's to say.
  if (/career returner|returnship|career break/.test(l)) return null;
  // "Have you worked for PricewaterhouseCoopers?" The resume lists employers.
  {
    const m = l.match(/have you (?:ever |previously )?(?:worked|been employed) (?:for|at|by) ([a-z0-9&.' -]{3,40})/);
    if (m) {
      const name = m[1].replace(/\b(or|and|any|its|the|a|an|before|previously|in the past)\b.*$/, "").trim().split(/\s+/)[0] ?? "";
      // "Have you been employed for at least 18 years..." names no employer.
      // Named on the resume: yes. Not named: the person's to say (or "No"
      // from their statement that the resume lists every employer, in
      // answerQuestion).
      if (name.length > 2 && !/^(at|least|more|over|than|\d+)$/.test(name)) return resume.includes(name) ? "Yes" : null;
    }
  }

  // "Have you led account managers, as a manager or a team lead?" What the
  // resume shows of leading anyone.
  // A resume that does not show it says nothing: never a No on the
  // person's behalf for something they may have done.
  if (/\bhave you (ever |previously )?(led|managed|supervised|mentored|coached|trained)\b/.test(l)) {
    return /\b(supervis\w*|manag(ed|er|ing)\w*|team lead\w*|led (a|the) team|director|mentor\w*|coach\w*|train(ed|ing) (new|staff|team|employees))\b/.test(resume) ? "Yes" : null;
  }

  // "Are you currently or previously an employee, intern or contractor of
  // ours?" The resume lists every employer; one that is not on it is a no.
  if (/\b(currently or previously|current or former|previously or currently|former or current|now or (ever|previously))\b[^?]{0,60}\b(employee|employed|intern|contractor|worker|worked|affiliat\w*)\b/.test(l)) {
    return null;
  }
  // "Are you currently employed?" The resume says whether a job runs to now;
  // one that shows none says no only where the person said it is complete
  // and up to date.
  if (/^are you (currently|presently) employed\b/.test(l)) {
    return /\b(present|current)\b/.test(resume) ? "Yes" : complete ? "No" : null;
  }

  // Conflicts, restrictions and adverse history: No. Not sponsorship: that
  // is the person's own immigration status, answered from what they put on
  // file (answerQuestion) for the United States only, and never assumed.
  if (/\b(convicted|conviction|felony|felonies|misdemean|criminal|pleaded|plead guilty)/.test(l)) return null;
  // Until 29 Nov every one of these was answered "No" for everybody:
  // relatives, a financial interest, a conflict of interest, a non-compete,
  // being terminated or disciplined, a debarment, a lawsuit, a bankruptcy,
  // a government official. Each is the person's to state: from their own
  // statement where one covers it (terminated, restrictive_agreement,
  // debarment: statementAnswer in answerQuestion), otherwise by them, once
  // per wording (the questionnaire). Only being represented by an agency in
  // this application is known here: this program applies directly, so
  // nobody represents it.
  if (/relationship|relative|related to|family member|financial interest|conflict of interest|non-?compete|restrictive covenant|subject to any|terminated|discharged|dismissed|disciplin|debarr|sanction|suspended|revoked|lawsuit|bankrupt|government official/.test(l)) {
    return null;
  }
  if (/represented by|recruiting agency|staffing agency|third.party recruiter/.test(l)) {
    return "No";
  }

  // Facts about the person, never assumed: a licence, a certification, a
  // clearance, an age, "at least N" of anything, an eligibility, the body
  // (lifting, standing), the hours (nights, weekends, shifts, overtime, a
  // schedule), when they can start, travel, relocation, transportation, a
  // degree, a background check or drug test (screening.mjs PERSONAL_FACT).
  // "Applying for the job is already a claim to these" was the rule here
  // until 29 Nov, and it said Yes to "Are you available to work nights?"
  // and "Are you able to lift 50 pounds?" for people nobody had asked.
  // They wait for the person's own answer, asked once in the questionnaire
  // and used again for the same question however a form writes it; the
  // rules before this answer the ones the record does hold (a date of
  // birth, "can you pass a background check", the start date on file).
  // "Are you available to start immediately?" From the start on file.
  if (/\b(start|begin|join)\b[^?]{0,20}\b(immediately|right away|asap|now)\b/.test(l)) {
    return /\b(immediate(ly)?|asap|right away|now|any ?time)\b/i.test(String(p?.earliest_start ?? "")) ? "Yes" : null;
  }
  if (PERSONAL_FACT.test(l)) return null;
  // What applying itself says: the employer's terms and process, its pay,
  // an interest in the job, and working where the search was set to look
  // (the radius the person chose).
  if (/\b(understand|agree|acknowledge|certify|confirm|hourly rate|pay rate|starting (pay|rate|salary)|salary range|compensation|within your|acceptable|meets? your|work for you|interested in|commute|on-?site|in-?person)\b/.test(l)) {
    return "Yes";
  }
  // Able, willing, available, comfortable, can you: about the person, and
  // nothing on file says. Theirs to answer.
  return null;
}

/**
 * Answers that come from the posting or from plain evidence, tried only after
 * the profile and every saved answer have had their say — so anything the
 * user has set in the panel always wins over these.
 */
function lastResort(label, p, job) {
  const l = String(label ?? "");
  // As defaultYesNo: where the record speaks against it, the person answers.
  if (knowledgeBlocks(l, knowCtx(p))) return null;
  // Two questions in one, which answerQuestion weighed one condition at a
  // time and found the record does not settle: nothing below answers it
  // from one of the two (screening.mjs).
  if (isCompound(l)) return null;

  // "Are you currently a U.S. citizen or national, an alien lawfully
  // admitted for permanent residence, a refugee…" — the export-control
  // question. A citizen is the first thing on its list, so a profile that
  // says United States answers it; nothing else on file does.
  if (/\bu\.?s\.? citizen or national\b|lawfully admitted for permanent residence|\bare you a u\.?s\.? person\b/i.test(l)) {
    return /^united states\b/i.test(String(p?.citizenship ?? "").trim()) ? "Yes" : null;
  }
  // "Please select the country or countries you anticipate working in":
  // the posting's own country, which every posting kept is in.
  if (/\bcountr(y|ies)\b[^?]{0,40}\b(anticipate|expect|plan|intend|will be) (to )?work/i.test(l) || /\bwhich countr(y|ies) (will|would|do) you (be )?work/i.test(l)) {
    const c = String(p?.country ?? "").trim();
    return !c || /^(us|usa|united states)/i.test(c) ? "United States" : c;
  }
  // "Are you a licensed RN?" The resume says so or it does not; a licence
  // is never claimed on the strength of applying.
  {
    const m = l.match(/\b(?:are you|do you (?:have|hold)|have you)\b[^?]{0,20}\b(?:a |an |your )?(?:currently |actively )?(?:licensed|certified|registered|credentialed)\s+([a-z][a-z .&/-]{1,40}?)\s*\*?\s*(\?|$)/i);
    if (m) {
      const what = m[1].trim().toLowerCase();
      const text = String(p?.resume_text ?? "").toLowerCase();
      const words = what.split(/[^a-z0-9]+/).filter((w) => w.length > 1);
      const there = words.length > 0 && (text.includes(what) || (words.length === 1 && new RegExp(`\\b${words[0]}\\b`).test(text)));
      // Never a No on the person's behalf: a licence held and not written
      // on the resume would be denied to an employer under their name.
      if (!there) {
        console.log(`    "${l.slice(0, 50)}" is left for the person: the resume does not name it`);
        return null;
      }
      console.log(`    assumed "Yes" for "${l.slice(0, 50)}" (the resume names it)`);
      return "Yes";
    }
  }
  // "Do you have experience within B2B SaaS or Martech?" Yes where the
  // resume itself names one of the things asked about; where it names
  // none, it is left for the person — a No here turns away somebody who
  // has the experience and did not write the word.
  {
    const m = l.match(/^\s*do you have (?:any |prior |previous |direct |professional |hands-on )*experience (?:with|in|within|using|working (?:with|in))\s+([a-z0-9][a-z0-9 .&/,+-]{1,70}?)\s*\*?\s*(\?|$)/i);
    if (m && !NEVER_INFER.test(l)) {
      const text = ` ${`${p?.resume_text ?? ""} ${CONFIRMED_QUALS.map((q) => q.term).join(" ")}`.toLowerCase().replace(/[^a-z0-9+#]+/g, " ")} `;
      const things = m[1].toLowerCase().split(/\s*(?:,|\/|\bor\b|\band\b|&)\s*/).map((t) => t.replace(/[^a-z0-9+# ]+/g, " ").replace(/\s+/g, " ").trim()).filter((t) => t.length > 1);
      // The phrase as written, or each of its words somewhere: "B2B SaaS"
      // is on a resume that says "SaaS" in one line and "B2B" in another.
      const named = things.find((t) => text.includes(` ${t} `) || (t.includes(" ") && t.split(" ").every((w) => w.length > 2 && text.includes(` ${w} `))));
      if (named) {
        console.log(`    assumed "Yes" for "${l.slice(0, 50)}" (the resume names ${named})`);
        return "Yes";
      }
      console.log(`    "${l.slice(0, 50)}" is left for the person: the resume names none of ${JSON.stringify(things.slice(0, 4))}`);
    }
  }
  // "Do you want to work in <the place the posting is in>?" Applying says so.
  if (/^\s*(do|would) you (want|like|wish) to work (in|at|out of|from)\b/i.test(l)) return "Yes";

  // "Which metro area are you located in?" The town and state on the
  // profile; a list of areas is then read against it (placeOption), and a
  // plain box takes it as it is. With either missing it is left alone.
  if (/\bmetro(politan)? area\b|\bwhich (area|region|market) (are|do) you\b|\bwhere are you (currently )?(located|based)\b|\bwhat (city|area) (are|do) you (currently )?(located|based|live|reside)/i.test(l) && !/relocat|willing|open to/i.test(l)) {
    if (p?.city && p?.state) return `${p.city}, ${p.state}`;
  }

  // "Please select the country or countries you anticipate working in for
  // this role", over a list to tick. Two Greenhouse applications in one
  // live round stopped on it. It asks where the work will be done, not
  // what anyone's citizenship is: the country on the profile, which is
  // where the person lives and searches. With none on the profile it is
  // left for them.
  if (/\bcountr(y|ies)\b/i.test(l) && /\b(anticipate|expect|plan|intend)\w* (to (be )?)?work|\bwork(ing)? (from|in)\b|\bbe (based|located|working)\b|\bwhere (will|would) you (be )?work/i.test(l) && !/citizen|authoriz|sponsor|visa|passport|born|nationalit/i.test(l)) {
    if (p?.country) return String(p.country);
  }

  // "In what cities are you available to work?" over a list of offices. The
  // posting was chosen because it is within reach, so its own city is the
  // answer; a posting with no city falls back to the profile's.
  if (
    /\b(city|cities|offices?|locations?)\b/i.test(l) &&
    /\b(available|prefer\w*|willing|interested|work from|based|apply\w* for)\b/i.test(l)
  ) {
    const city = String(job?.location ?? "").split(/[,;|(/]/)[0].trim();
    if (city && !/remote|multiple|various|anywhere/i.test(city)) return city;
    return p.city ?? null;
  }

  // "Where do you plan to work from?" over a list of states. The posting was
  // chosen because it is in reach of home, so home is where from.
  if (/\bwhere (do|will|would) you (plan|intend|expect|want) to (work|be working|be located|be based)\b|\bwhere (will|would) you be (working|located|based)\b|\bwhich state (do|will|would) you\b[^?]{0,30}\b(work|live|reside)/i.test(l)) {
    if (p?.state) return p.state;
  }

  // "Which best represents the size of the teams you have led?" The resume
  // gives a number or it does not; without one, the smallest is the claim
  // that cannot be wrong.
  if (/\b(size of the teams?|how many (people|employees|direct reports|associates|team members)|number of (direct reports|people|employees) (you|that you))\b/i.test(l) && /\b(led|lead|manage|managed|supervis\w*|direct reports)\b/i.test(l)) {
    const r = String(job?.tailored_resume || p?.resume_text || "");
    const m =
      r.match(/\b(?:team|staff|crew|group) of (\d{1,4})\b/i) ??
      r.match(/\b(?:led|managed|supervised|oversaw|directed)\s+(?:a\s+)?(?:team of\s+)?(\d{1,4})\+?\s+(?:employees|people|associates|team members|staff|direct reports|reps|technicians|workers)/i) ??
      r.match(/\b(\d{1,4})\+?\s+(?:direct reports|employees|team members|associates)\b/i);
    // Without a number on the resume it is the person's to say ("1" was
    // answered for everybody until 29 Nov, a team nobody said they led).
    return m ? String(Number(m[1])) : null;
  }
  // "What type of leadership experience do you have?"
  if (/\b(type|kind) of leadership experience\b/i.test(l)) {
    const r = String(job?.tailored_resume || p?.resume_text || "").toLowerCase();
    if (/\b(army|navy|air force|marine corps|marines|coast guard|national guard|military)\b/.test(r)) return "Military";
    if (/\b(retail|store|shop|merchandis\w*|restaurant|franchise)\b/.test(r)) return "Retail";
    // Nothing on the resume to go by: the person's to say, not "Other".
    return null;
  }

  // "Prologis uses HiredScore, an AI-enabled tool…" over "I agree" and "I opt
  // out". The resume was written to be read against the posting, so having
  // it read that way is agreed to.
  if (/hiredscore|ai-enabled|ai-powered|artificial intelligence|automated (tool|screening|decision|processing|assessment)/i.test(l)) {
    return "Yes";
  }

  // "Type to add skills", required. A skill the resume actually names.
  if (/\bskills?\b/i.test(l) && /\b(add|search|select|type)\b/i.test(l)) {
    const resume = String(job?.tailored_resume || p?.resume_text || "").toLowerCase();
    const known = ["Customer Service", "Microsoft Excel", "Sales", "Inventory Management", "Scheduling", "SQL",
                   "Vendor Management", "Microsoft Office", "Project Management", "Data Analysis", "Leadership", "Communication"];
    // A skill the resume names, or nothing: "Communication" was typed for
    // everybody whose resume named none of these until 29 Nov.
    return known.find((k) => resume.includes(k.toLowerCase())) ?? null;
  }

  // "What is your highest level of education?" as a search box. The resume
  // says, and the level's own word finds it in whatever list is offered.
  if (/highest (level of )?education|highest degree|education level|level of education/i.test(l) && !/^\s*(have|has|do|did|are|were) you\b/i.test(l)) {
    const word = { doctorate: "Doctorate", master: "Master", bachelor: "Bachelor", associate: "Associate", highschool: "High School" }[
      highestDegree(job?.tailored_resume || p?.resume_text) ?? ""
    ];
    if (word) return word;
  }

  const assumed = defaultYesNo(l, p);
  if (assumed) {
    console.log(`    assumed "${assumed}" for "${l.replace(/\s+/g, " ").slice(0, 60)}"`);
    return assumed;
  }

  // "Select all the languages you speak fluently." The resume and every
  // answer on file are in English, so English is the one language there is
  // evidence for. More can be added in the panel and will be used instead.
  if (/\blanguages?\b/i.test(l) && /\b(speak|spoken|fluen\w*|proficien\w*|comfortable)\b/i.test(l)) {
    return "English";
  }
  return null;
}

/** The option to click: an exact answer if the list has one, else the first
 *  wording the employer offers that means the same thing. */
function bestOption(offered, want, label) {
  const texts = offered.map((o) => norm(o.text));
  const target = norm(want);
  const names = [target, norm(STATE_NAMES[String(want ?? "").trim().toUpperCase()])].filter(Boolean);

  for (const n of names) {
    const i = texts.indexOf(n);
    if (i >= 0) return offered[i];
  }
  // One answer under its several spellings, on every portal (normalize.mjs).
  {
    const i = optionMeaning(offered.map((o) => o.text), want, label);
    if (i >= 0) { used("answer recognised under another spelling"); return offered[i]; }
  }
  // A place against a list of areas: "Which metro area are you located in?"
  if (/,\s*[A-Za-z]{2,}\s*$/.test(String(want ?? "")) && /\b(metro|area|region|market|location|located|office|city|cities|hub)\b/i.test(String(label ?? ""))) {
    const i = placeOption(offered.map((o) => o.text), want);
    if (i >= 0) { used("answer recognised under another spelling"); return offered[i]; }
  }
  // "Yes, they have been employed…" / "No, they have not…": a yes or a no
  // with the question repeated after it. Taken only when exactly one option
  // opens with the word, so two different kinds of "no" are never chosen
  // between.
  if (/^(yes|no)$/.test(target)) {
    const opens = offered.filter((o) => new RegExp(`^${target}\\b`, "i").test(String(o.text).trim()));
    if (opens.length === 1) return opens[0];
  }
  // "I am…" over "16 years old", "17 years old", "18 years old or older",
  // answered yes to being eighteen: the one line that is eighteen or over.
  // An Oracle application stopped on exactly this, every other field filled.
  if (/^(yes|true)$/.test(target) && /\b(18|eighteen)\b/i.test(String(label ?? ""))) {
    const i = ageOption(offered.map((o) => o.text), true);
    if (i >= 0) { used("answer recognised under another spelling"); return offered[i]; }
  }
  // A county against a list that writes it with "County" after the name, or without.
  if (/\bcounty\b/i.test(String(label ?? "")) && target) {
    const bare = (t) => norm(t).replace(/\s+(county|parish|borough)$/, "").trim();
    const hits = offered.filter((o) => bare(o.text) === bare(want));
    if (hits.length === 1) return hits[0];
  }
  // "BA/BS/BSN", "MA/MS/MBA": the level by its letters.
  if (/^(bachelor|master|associate)/.test(target)) {
    const letters =
      /^bachelor/.test(target) ? /(^|[^a-z])b\.?[as]\.?([^a-z]|$)/i
      : /^master/.test(target) ? /(^|[^a-z])(m\.?[as]\.?|mba)([^a-z]|$)/i
      : /(^|[^a-z])a\.?[as]\.?([^a-z]|$)|associates?/i;
    const named = offered.filter((o) => new RegExp(`\\b${target.split(" ")[0]}`, "i").test(o.text));
    if (!named.length) {
      const i = offered.findIndex((o) => letters.test(String(o.text)));
      if (i >= 0) return offered[i];
    }
  }
  // Two weeks' notice, against whatever periods the employer lists.
  if (/\bnotice\b/i.test(String(label ?? "")) && /^2 weeks$/i.test(String(want ?? "").trim())) {
    for (const re of [/^(2|two) weeks?\b/i, /\b(2|two) weeks?\b/i, /\b14 days\b/i, /less than (1|one|a) month|within (1|one|a) month|up to (1|one|a) month/i, /^(1|one) month\b|\b30 days\b/i, /immediate/i]) {
      const i = offered.findIndex((o) => re.test(String(o.text).trim()));
      if (i >= 0) return offered[i];
    }
  }
  // "Indicate your proficiency of the English language" over Basic … Fluent.
  // The resume and every answer on file are written in it.
  if (/\benglish\b/i.test(String(label ?? "")) && /proficien|fluen|level|speak|spoken|written|verbal|read|command/i.test(String(label ?? ""))) {
    for (const re of [/native/i, /fluent/i, /bilingual/i, /advanced|full professional|proficient/i]) {
      const i = offered.findIndex((o) => re.test(o.text) && !/^(non|not|no)\b/i.test(String(o.text).trim()));
      if (i >= 0) return offered[i];
    }
  }
  // "What is your willingness to travel?" answered Yes, against a list of
  // percentages: the smallest amount on offer that is not a refusal.
  if (/\btravel/i.test(String(label ?? "")) && /^(yes|true)$/i.test(String(want ?? "").trim())) {
    const i = offered.findIndex((o) => /\d/.test(o.text) && !/^(0%?|none|no|not)\b/i.test(String(o.text).trim()));
    if (i >= 0) return offered[i];
  }
  // A number against a list of ranges. The profile says 5 years and the form
  // offers "0-1 year", "1-3 years", "3+ years": the answer is in there, just
  // not spelled as a 5.
  const asNumber = String(want ?? "").trim().replace(/[$,\s]/g, "").replace(/^(\d+(?:\.\d+)?)k$/i, (_, n) => String(Number(n) * 1000));
  if (/^\d+(\.\d+)?$/.test(asNumber)) {
    const v = Number(asNumber);
    let hit = -1;
    offered.forEach((o, i) => {
      // "50,000 - 75,000" is one range, not the numbers 000 and 75.
      const t = String(o.text).toLowerCase().replace(/[$£€]/g, "").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/(\d+)\s*k\b/g, "$1000");
      let lo = null;
      let hi = null;
      let m;
      if ((m = t.match(/(\d+)\s*(?:-|–|—|to)\s*(\d+)/))) [lo, hi] = [Number(m[1]), Number(m[2])];
      else if ((m = t.match(/(\d+)\s*\+|(\d+)\s*(?:years?\s*)?or more|(?:more than|over|at least)\s*(\d+)/))) [lo, hi] = [Number(m[1] ?? m[2] ?? m[3]), Infinity];
      else if ((m = t.match(/(?:less than|under|fewer than|up to)\s*(\d+)/))) [lo, hi] = [0, Number(m[1])];
      else if (/^(none|no experience)/.test(t)) [lo, hi] = [0, 0];
      // A value on a shared edge ("1-3", "3+") goes to the higher band.
      if (lo !== null && v >= lo && v <= hi) hit = i;
    });
    if (hit >= 0) return offered[hit];
  }

  // For "how did you hear about us", the known wordings come before the loose
  // match below. Xylem offers both "Website" and "Xylem Corporate Website";
  // "company website" CONTAINS "website", so the loose match took the short
  // one — a category heading that selects nothing — and the required field
  // stayed empty on a 53-field application.
  const aboutSource = /hear about|learn about|find (out )?about|come across|discover|source|referr/i.test(String(label));
  if (aboutSource) {
    for (const re of SOURCE_PREFS.slice(0, 4)) {
      const i = offered.findIndex((o) => re.test(o.text));
      if (i >= 0) return offered[i];
    }
  }

  for (const n of names) {
    if (n.length < 4) continue;
    const i = texts.findIndex((t) => t.includes(n) || n.includes(t));
    if (i >= 0) return offered[i];
  }

  // "High School/GED, College/University, Graduate School, Other" — the level
  // named by where it was earned rather than by the degree.
  if (/education|degree/i.test(String(label))) {
    const place =
      /^bachelor/.test(target) ? /college|university|undergraduate|4.?year/i
      : /^(master|doctorate)/.test(target) ? /graduate|post.?grad/i
      : /^associate/.test(target) ? /associate|2.?year|some college|community college/i
      : /^high school/.test(target) ? /high school|ged|secondary/i
      : null;
    if (place) {
      const i = offered.findIndex((o) => place.test(o.text) && !(/^bachelor/.test(target) && /graduate school|post/i.test(o.text)));
      if (i >= 0) return offered[i];
    }
  }

  // A field of study is whatever the school called it, and no employer's list
  // has that exact name: the resume says "Law & Justice Studies" and Ryder
  // offers several hundred subjects, none spelled that way. Take the offered
  // subject sharing the most of its meaningful words — the first-named word
  // breaking ties — which is what a person scrolling the list would do.
  if (/field of study|major|discipline|area of study|concentration|course of study/i.test(String(label))) {
    const FILLER = new Set(["studies", "study", "and", "the", "of", "in", "general", "science", "sciences", "arts"]);
    const words = target.split(" ").filter((w) => w.length > 2 && !FILLER.has(w));
    let best = null;
    texts.forEach((t, i) => {
      const have = new Set(t.split(" "));
      const shared = words.filter((w) => have.has(w));
      if (!shared.length) return;
      const rank = [shared.length, -words.indexOf(shared[0]), -t.length];
      if (!best || rank[0] > best.rank[0] || (rank[0] === best.rank[0] && (rank[1] > best.rank[1] || (rank[1] === best.rank[1] && rank[2] > best.rank[2])))) {
        best = { i, rank };
      }
    });
    if (best) return offered[best.i];
  }

  // "No" is not always spelled "No".
  //
  // A questionnaire offers "I have never been employed by the U.S. Federal
  // Government." and "Not to my knowledge" where the answer on file is No,
  // and five applications stopped on exactly that. The answer is the same
  // answer; only the employer's words differ.
  const NEGATIVE =
    /\b(never|not to my knowledge|none of the above|i have not|i do not|i am not|i'm not|does not|neither|^no\b)/i;
  // "Yes" is not always spelled Yes either. An attestation offers one
  // option and it reads "I agree"; the portal then says the field is
  // required while the answer table had already decided to agree to it.
  const POSITIVE =
    /\b(i am currently|i have been|currently employed|^yes\b)|^i (agree|accept|consent|acknowledge|certify|confirm|understand|have read)/i;

  if (/^no$/i.test(target)) {
    const i = offered.findIndex((o) => NEGATIVE.test(o.text));
    if (i >= 0) return offered[i];
  }
  // A notice that only asks to be acknowledged: "I have read and acknowledge
  // this notice." beside "Continue", or beside "Resident of Maine – Does Not
  // Apply". Lowe's has eight of them, and whatever was on file for the
  // question — nothing, usually — the acknowledgement is the answer.
  if (!/\b(race|racial|ethnic\w*|hispanic|latin\w*|gender|sex|veteran|disabilit\w*)\b/i.test(String(label))) {
    const acks = offered.filter((o) => /^i have read and (acknowledge|agree|understand)/i.test(String(o.text).trim()));
    if (acks.length === 1) return acks[0];
  }
  if (/^yes$/i.test(target)) {
    const i = offered.findIndex((o) => POSITIVE.test(o.text));
    if (i >= 0) return offered[i];
    // Consent to the employer's own screening tool, however many ways the
    // list words it: the first that consents.
    if (/use of ai\b|hiredscore|ai-enabled|ai-powered|artificial intelligence/i.test(String(label))) {
      const c = offered.findIndex((o) => /\b(consent|agree)\b/i.test(o.text) && !/\b(do not|don'?t|opt out|decline|withhold)\b/i.test(o.text));
      if (c >= 0) return offered[c];
    }
    // One thing to choose, and it is a consent: "By checking this box, I
    // consent to…" is what yes looks like on that list.
    const real = offered.filter((o) => o.text && !/^select one$/i.test(o.text.trim()));
    if (real.length === 1 && /\bi (consent|agree|accept|acknowledge|understand)\b/i.test(real[0].text)) return real[0];
    // Or two, one consenting and one not, each behind the same preamble:
    // "By checking this box, I consent…" / "…I do not consent…".
    const gives = real.filter((o) => /\bi (consent|agree|accept)\b/i.test(o.text) && !/\b(do not|don'?t|decline to|refuse to)\s+(consent|agree|accept)\b/i.test(o.text));
    if (gives.length === 1) return gives[0];
  }

  // The answer on file is rarely the bare word "no".
  //
  // A self-identification is stored the way the question is usually worded —
  // "I am not a protected veteran" — and the portal offers "No, I am not a
  // veteran or active member". Neither string contains the other, so the
  // literal and substring passes both miss, and the two branches above never
  // fire because they require the target to BE the word yes or no. Three
  // applications stopped one field short on exactly this.
  //
  // So where the stored answer itself carries a polarity, take the offered
  // option with the same one — but only when exactly one option has it. A
  // list holding two negatives ("No, I do not have a disability" and "I do
  // not want to answer") has no single right answer, and guessing between
  // them would put an answer nobody chose on a real application. Returning
  // null there is what happens today anyway, so this only ever adds matches.
  for (const [polarity, re] of [["negative", NEGATIVE], ["positive", POSITIVE]]) {
    if (!re.test(target)) continue;
    const hits = offered.filter((o) => re.test(o.text));
    if (hits.length === 1) {
      console.log(`      matched on ${polarity} wording: "${hits[0].text.slice(0, 48)}"`);
      return hits[0];
    }
    break;
  }

  // An answer on file that is itself "I would rather not say" is the list's
  // own way of not saying, whatever the question and however the list words
  // it. One portal asked "Are you a person of color?" and offered "I CHOOSE
  // NOT TO DISCLOSE"; the answer on file was "Decline to self-identify", no
  // word of the question named a subject this code knew, and the box was
  // left empty on a finished form.
  {
    const DECLINES = /prefer not|decline|don'?t wish|do not wish|choose not|not to answer|rather not|not (to )?disclose|not to say|not (want|wish) to/i;
    if (DECLINES.test(String(want))) {
      const i = offered.findIndex((o) => DECLINES.test(o.text));
      if (i >= 0) {
        console.log(`      declined "${String(label).slice(0, 30)}" in the list's own words`);
        return offered[i];
      }
    }
  }

  // A self-identification that matches nothing is declined, not guessed —
  // the rule the Workday picker has had all along and this path never got.
  // Declining is an answer the candidate is entitled to give; choosing among
  // options they never chose is not.
  if (DECLINE_BY_DEFAULT && /\b(race|racial|ethnic\w*|hispanic|latin\w*|gender|sex|veteran|disabilit\w*)\b/i.test(String(label))) {
    const i = offered.findIndex((o) =>
      /prefer not|decline|don'?t wish|do not wish|choose not|not to answer|rather not|not (to )?disclose/i.test(o.text),
    );
    if (i >= 0) {
      console.log(`      declined "${String(label).slice(0, 30)}" — nothing offered matches what is on file`);
      return offered[i];
    }
  }

  // Only fall back to a synonym where the question is the one we know has no
  // agreed wording. Guessing at an arbitrary question would put an answer on
  // a real application that nobody chose.
  if (/hear about|learn about|find (out )?about|come across|discover|source|referr/i.test(String(label))) {
    for (const re of SOURCE_PREFS) {
      const i = offered.findIndex((o) => re.test(o.text));
      if (i >= 0) return offered[i];
    }
  }
  return null;
}

// Questions never answered from the resume, whatever it appears to say.
//
// Self-identification is the candidate's to make and nobody else's: a guess
// at someone's disability status, race, gender or veteran status is wrong
// even when it is accurate, because they did not make it. Convictions and
// sponsorship carry legal weight. Salary and willingness to relocate or
// commute are preferences a resume does not hold.
// And nothing about who the person is in law or in years: one run read
// "a U.S. person is a citizen, legal permanent resident…" off a resume and
// chose "None of the above", and another gave an age band.
const NEVER_INFER_ABOUT_THEM =
  /disabilit|veteran|\brace\b|ethnic|hispanic|latino|gender|\bsex\b|pronoun|felony|convict|criminal|misdemean|sponsorship|\bvisa\b|salary|compensation|relocat|commut|willing to|desired|expected pay|citizen|u\.?s\.? person|permanent resident|national origin|immigration|work authori[sz]|\bage\b|how old|date of birth|religio|marital|pregnan|orientation|transgender/i;
// Nor facts about the person that the resume cannot show and a model would
// only guess at: a licence, a clearance, an age, the body, the hours, travel,
// transportation, a background check or drug test (screening.mjs). Their
// own answer, or nothing.
// Nor what only the person can disclose (factgate.mjs): a dismissal, a
// non-compete, a debarment or sanction, earlier work for the employer,
// relatives or household there, a conflict or financial interest. Answered
// "No" by rules for everybody until 29 Nov; never by a model either.
const NEVER_DISCLOSE = /\b(terminat\w*|fired|dismiss\w*|discharg\w*|asked to resign|forced to resign|non.?compete|non.?solicit\w*|restrictive covenant|debar\w*|sanction\w*|exclusion list|relatives?|family members?|household|conflicts? of interest|financial interest|former employee|current or former|previously (worked|employed|applied|interviewed)|ever (worked|been employed) (for|at|by|as)|(worked|employed) (for|at|by) (us|this|our)\b)/;
const NEVER_INFER = new RegExp(`${NEVER_INFER_ABOUT_THEM.source}|${NEVER_DISCLOSE.source}|\\blicen[sc]e|\\bclearance\\b|\\b(lift|lifting|stand for|standing for)\\b|\\b(weekends?|nights?|overtime|holidays?|shifts?|evenings?)\\b|\\btravel\\b|\\btransportation\\b|\\bdrug (test|screen)|background check|\\b(1[4-9]|2[0-5]) ?(\\+|or older|years of age|years old)|\\bat least (1[4-9]|2[0-5])\\b`, "i");

// What the resume says about education, read from its own words. No model
// call, so it still works on a day when Gemini is returning 503 — which is
// most of today.
const DEGREES = [
  ["doctorate", /\b(ph\.? ?d|doctorate|doctoral|juris doctor|\bj\.?d\.?\b|\bm\.?d\.?\b)\b/i],
  ["master", /\b(master'?s?|m\.? ?s\.?|m\.? ?b\.? ?a\.?|m\.? ?a\.?|msc|mfa|meng)\b/i],
  ["bachelor", /\b(bachelor'?s?|b\.? ?s\.?|b\.? ?a\.?|bsc|beng|undergraduate degree)\b/i],
  ["associate", /\b(associate'?s?|a\.? ?a\.?\b|a\.? ?s\.?\b)\b/i],
  ["highschool", /\b(high school|ged|secondary school)\b/i],
];

// How an option list words each level. Ordered longest-first inside each
// level so "No Diploma or Degree" never satisfies a search for "degree".
const DEGREE_OPTION = {
  doctorate: /\b(doctorate|doctoral|ph\.? ?d|juris|\bm\.?d\.?\b)\b/i,
  master: /\bmaster/i,
  bachelor: /\bbachelor|\b4[- ]year degree\b/i,
  associate: /\bassociate|\b2[- ]year degree\b/i,
  highschool: /\b(high school|ged|secondary)\b/i,
};

/**
 * The option for the resume's highest degree, in a list that may spell it out
 * or abbreviate it.
 *
 * Ryder's list reads HS, GED, A.S., A.A., B.S.C., B.E., B.B.A., B.A., B.S. …
 * and "bachelor" appears nowhere in it, so a search for the word found
 * nothing and a required box stayed on "Select One". The resume's own
 * abbreviation is tried first — B.A. is not B.S. — then the usual ones for
 * that level.
 */
/**
 * A word to open a list with when nothing is on file for its question. Only
 * for lists whose own options decide the answer; null for everything else,
 * which is left for the owner as before.
 */
function listProbe(label, profile) {
  const l = String(label ?? "").toLowerCase();
  if (/^(note|notice)\b|acknowledg/.test(l)) return "Acknowledge";
  if (/highest (level|degree)|level of education|education level/.test(l)) {
    const level = highestDegree(profile?.resume_text ?? "");
    return level ? { doctorate: "Doctorate", master: "Master", bachelor: "Bachelor", associate: "Associate", highschool: "High School" }[level] ?? null : null;
  }
  if (/where are you (currently )?(located|based)|current location/.test(l)) {
    const st = String(profile?.state ?? "").trim();
    return STATES[st.toUpperCase()] ?? (st || null);
  }
  return null;
}

function degreeOption(options, resume) {
  const level = highestDegree(resume);
  if (!level) return null;
  const spelled = options.find((o) => DEGREE_OPTION[level]?.test(o));
  if (spelled) return spelled;

  const squash = (v) => String(v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const ABBR = {
    doctorate: ["phd", "jd", "md", "edd"],
    master: ["ms", "ma", "mba", "msc", "meng"],
    bachelor: ["bs", "ba", "bsc", "bba", "beng"],
    associate: ["as", "aa", "aas"],
    highschool: ["hs", "ged", "highschool", "highschooldiploma"],
  };
  const own = String(resume ?? "").match(
    /\b(Ph\.?\s?D\.?|M\.?B\.?A\.?|B\.?B\.?A\.?|B\.?\s?S\.?|B\.?\s?A\.?|M\.?\s?S\.?|M\.?\s?A\.?|A\.?\s?S\.?|A\.?\s?A\.?)(?=[\s,;:)]|$)/,
  );
  // Spelled out on the resume, abbreviated in the list: "Bachelor of Arts"
  // is B.A., and offering B.S. for it would be a different degree.
  const SPELLED = [
    [/bachelor of business/i, "bba"], [/bachelor of arts/i, "ba"], [/bachelor of science/i, "bs"],
    [/master of business/i, "mba"], [/master of arts/i, "ma"], [/master of science/i, "ms"],
    [/associate of arts/i, "aa"], [/associate of (applied )?science/i, "as"],
  ];
  const named = SPELLED.find(([re]) => re.test(String(resume ?? "")))?.[1];
  const mine = [own ? squash(own[1]) : null, named].filter((a) => a && ABBR[level].includes(a));
  for (const a of [...mine, ...ABBR[level]]) {
    const hit = options.find((o) => squash(o) === a);
    if (hit) return hit;
  }
  return null;
}

function highestDegree(resume) {
  for (const [level, re] of DEGREES) if (re.test(String(resume ?? ""))) return level;
  return null;
}

// The most recent job, read from the resume once per run and reused.
let WORK;
// What stopped each application of this run, in a line.
const STOPS = [];
// For each job of this run: how its resume matched the posting, and what it could not show.
const ATS_REPORT = new Map();
// The last look at each resume of this run, counted, for the line at the end.
// How often each newer part of the engine was reached in this run, for one
// line at its end: a part that never runs in an ordinary run is not a part.
const USED = {};
// The hiring system of the posting being worked, where one is (set around
// each job): the question and model counters are kept per system as well,
// since a lane is not one portal (lanecount.mjs).
const JOB_ATS = new AsyncLocalStorage();
const BY_ATS = perAtsTally();
const used = (what, n = 1) => {
  USED[what] = (USED[what] ?? 0) + n;
  BY_ATS.add(JOB_ATS.getStore(), what, n);
};
// Every request put to a free model, apart from the questions it answered:
// a 429 waited out and asked again, a busy model retried, another asked in
// its place (answers.mjs). Counts only.
onModelRequest((e) => { for (const what of requestParts(e)) used(what); });
// Where the answer to each question of a form came from, in counts (the
// lane records add them up; modeluse.mjs reads them). List and yes/no
// questions; the person's are every question left for them.
const Q_RULES = "question settled by the record, no model";
const Q_SAVED = "question settled by a saved answer";
const Q_MODEL = "question settled by the model";
const Q_PERSON = "question left for the person";
// What the person has confirmed about themselves beyond the resume
// (candidate.mjs): read once a round from their answers.
let CONFIRMED_QUALS = [];
const LAST_LOOK = { resumes: 0, tidied: 0, ownInstead: 0, contactAdded: 0, pdfRead: 0, pdfBad: 0, required: [] };

// Hosts whose inbox has already been checked for a verification link.
const CHECKED_INBOX = new Set();

/**
 * Wait for something to be true, not for a number to elapse.
 *
 * The applier spent 46 seconds per pass on fixed sleeps chosen to be long
 * enough for the slowest case, and a form with fifteen dropdowns paid that
 * fifteen times over. Polling costs the time the page actually needs.
 */
async function until(check, timeoutMs = 2000, stepMs = 100) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const got = await check().catch(() => null);
    if (got) return got;
    if (Date.now() >= deadline) return null;
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

/**
 * Whether a page says, in its own words, that the posting is no longer open.
 * Asked only where no application was found: a page with a form on it is
 * taken at its form, whatever else it says.
 */
async function postingGone(page) {
  const said = await page
    .evaluate(() => (document.body?.innerText ?? "").slice(0, 6000))
    .catch(() => "");
  return GONE_RE.test(String(said));
}

const CONTEXT_OPTIONS = {
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  viewport: { width: 1440, height: 900 },
  locale: "en-US",
  // A service worker's requests are not read by the window's filter (outbound.mjs).
  serviceWorkers: "block",
};

// Which job a line belongs to.
//
// Several jobs now run at once and their output interleaves. Every log line
// this project has ever been debugged from would become unreadable without
// a tag saying which application it describes.
const TAG = new AsyncLocalStorage();
const plainLog = console.log.bind(console);
// The lines that explain a failure, kept per job so the recap can repeat them.
//
// A run's log is several hundred interleaved lines and only its tail can be
// read from outside. "1 required item is still empty: how did you hear about
// us" is the verdict; the line that says WHY — what the list offered — is
// two hundred lines up. Keeping the few that matter beside each job turns
// two rounds into one.
const EVIDENCE = new Map();
const EVIDENCE_RE =
  /offered \[|offers to press|dismissed a banner|offers \[|offering \[|-> empty|did not take|refused|missing "|no options|never enabled|no box was found|what the form shows|own verdict|what was clicked|page offered|no form here|registering at|source trace|skills trace|prompt skeleton|password reset|    oracle |oracle:|resume reader|from the resume|is yes\/no but|self-identified|opened a second|pressed "|pressing "|pressed it|form state|click did not land|asked for a box|still on the login|page complaints|assumed "|wall|code lookup|no security code|by shape:|security questions|has no answer|required but no answer|page says|second list|found a subject|code in the boxes|after the code/;
console.log = (...parts) => {
  const n = TAG.getStore();
  if (n === undefined) return plainLog(...parts);
  if (typeof parts[0] === "string" && EVIDENCE_RE.test(parts[0])) {
    const kept = EVIDENCE.get(n) ?? [];
    kept.push(parts[0].trim().slice(0, /source trace|skills trace|prompt skeleton/.test(parts[0]) ? 1300 : 300));
    // The source trace is the one line that explains that field; never let
    // later lines push it out.
    const sticky = kept.filter((k) => /source trace|skills trace|prompt skeleton/.test(k)).slice(-3);
    EVIDENCE.set(n, [...sticky, ...kept.filter((k) => !/source trace|skills trace|prompt skeleton/.test(k)).slice(-8)]);
  }
  const [first, ...rest] = parts;
  return plainLog(typeof first === "string" ? `[${n}]${first}` : `[${n}]`, ...(typeof first === "string" ? rest : parts));
};

async function workHistory(profile, job) {
  if (WORK !== undefined) return WORK;
  WORK = null;
  const resume = job?.tailored_resume || profile?.resume_text;

  // The layouts this system knows, first; then the general reader. No quota,
  // no outage, no waiting.
  WORK = latestRoleFrom(job, profile);
  if (!WORK && resume) WORK = parseWorkFromResume(resume);
  // A title with no employer is half an answer, and the form will stop on
  // the other half: better the profile's own two fields, below.
  if (WORK && !WORK.company && profile?.current_company) WORK.company = profile.current_company;

  if (!WORK && resume && process.env.GEMINI_API_KEY) {
    WORK = await resumeFacts({ resume, apiKey: process.env.GEMINI_API_KEY }).catch(() => null);
  }
  // The profile knows these two even when the resume reader is unavailable,
  // which on a day of Gemini 503s is most of the time.
  if (!WORK && (profile?.current_company || profile?.target_role)) {
    WORK = {
      title: profile.target_role ?? "",
      company: profile.current_company ?? "",
      start_month: "", start_year: "", end_month: "", end_year: "", current: true,
    };
  }
  if (!WORK) {
    console.log(
      "    no work history available: the resume could not be parsed and the " +
        "profile has no company or role on it",
    );
  }
  if (WORK) {
    console.log(
      `    work history read: ${JSON.stringify({
        title: WORK.title ? "set" : "empty",
        company: WORK.company ? "set" : "empty",
        start: WORK.start_year ? "set" : "empty",
        current: WORK.current,
      })}`,
    );
  }
  return WORK;
}

/**
 * The work-experience boxes an ATS asks for one at a time.
 *
 * Booz Allen stopped on "job title", "company", and four separate month and
 * year boxes — every one of them stated in the resume that had just been
 * uploaded alongside the form.
 */
async function workAnswer(label, profile, job) {
  const l = String(label ?? "").toLowerCase();
  if (
    !/job title|position title|\btitle\b|company|employer|start date|end date|from date|to date|startdate|enddate|school|university|college|institution|field of study|major|course of study|discipline|role description|job description|describe your role|responsibilities|duties/.test(
      l,
    )
  ) {
    return null;
  }

  const w = await workHistory(profile, job);
  if (!w) return null;

  const isEnd = /end ?date|to date|enddate/.test(l);
  const wantsMonth = /month/.test(l);
  const wantsYear = /year/.test(l);

  if (/field of study|major|course of study|discipline/.test(l)) {
    return parseFieldOfStudy(job?.tailored_resume || profile?.resume_text);
  }
  if (/role description|job description|describe your role|responsibilities|duties/.test(l)) {
    return parseRoleDescription(job?.tailored_resume || profile?.resume_text);
  }
  if (/school|university|college|institution/.test(l)) {
    return (
      profile?.school ||
      parseSchoolFromResume(job?.tailored_resume || profile?.resume_text) ||
      null
    );
  }
  if (/company|employer/.test(l) && !/website|hear about/.test(l)) return w.company || null;
  if (/job title|position title|\btitle\b/.test(l)) return w.title || null;

  if (wantsMonth) {
    // A "datesection" box is a spinner that takes 3, not "March".
    const asNumber = (name) => {
      const i = MONTHS.findIndex((x) => x.toLowerCase() === String(name).toLowerCase());
      return i < 0 ? null : /datesection|spinner/.test(l) ? String(i + 1) : MONTHS[i];
    };
    if (isEnd) return w.current ? null : asNumber(w.end_month);
    return asNumber(w.start_month);
  }
  if (wantsYear) {
    if (isEnd) return w.current ? null : w.end_year || null;
    return w.start_year || null;
  }
  return null;
}

/**
 * An answer taken from the resume rather than waited for.
 *
 * The resume states most of this in plain words — "B.S., Rutgers University"
 * is the answer to "what is your highest level of education" — and waiting
 * for someone to retype it into a settings field is the system asking a
 * person for something it already has.
 */
const MODEL_FAILURES = new Set();
const selfIdSeen = new Set();
// What was worked out for a group of pick-one buttons, by the group's name.
const RADIO_PICKS = new Map();
// Whether ADP's sign-in has been looked at in this run.
const ADP_LOOKED = { done: false };
// The postings on which ADP's sign-in has been gone through in this run.
const ADP_SIGNED = new Set();
// One ADP sign-in at a time across the run's workers.
const ADP_BUSY = { on: false };
// ADP and an email it already holds an account for: see adpAlias.
const ADP_ALIAS = { use: false, tried: new Set() };
/** name@gmail.com as name+jobs@gmail.com: the same mailbox, another address. */
export function adpAlias(email) {
  const m = String(email ?? "").trim().match(/^([^@+\s]+)@(gmail\.com|googlemail\.com)$/i);
  return m ? `${m[1]}+jobs@${m[2]}` : null;
}

/**
 * An account on a UKG job board, made or signed in to.
 *
 * UKG shows a visitor the posting and a Sign In, and takes applications
 * only from an account on that employer's board. Its sign-in is a username
 * and a password; its sign-up an email and a password; neither asks for
 * anything else. One account is kept for each board — the board's own
 * address is its key — with a password made for it alone, saved where the
 * owner can see it, exactly as a Workday account is.
 */
const UKG_SIGNED = new Set();
// The host a UKG board's sign-in lives on, which is where its mail links point.
const LOGIN_HOST = { at: null };
// The owner's controlled test (ukgflow.mjs, decision 6): at most one account a run, and what it saw.
const UKG_TEST = { made: false, codeRead: false, humanCheck: false };
const UKG_ACCOUNT_RULE = () => ukgAccountsAllowed({ dryRun: DRY_RUN, createAccounts: true });
async function ukgAccount(page, form, profile, job, { signInOnly = false } = {}) {
  const startUrl = page.url();
  const where = [page.url(), ...page.frames().map((f) => f.url())].find((u) => /ultipro\.com|ukg\.(com|net)/i.test(u)) ?? page.url();
  const m = where.match(/https?:\/\/([^/]+)\/([^/]+)\/JobBoard\//i);
  let key = m ? `${m[1].toLowerCase()}/${m[2].toLowerCase()}` : (hostOf(where) ?? "ukg");
  const rows = (await db(`site_accounts?host=eq.${encodeURIComponent(key)}&select=*`).catch(() => [])) ?? [];
  let existing = rows[0] ?? null;
  const email = profile.email;
  let password = existing?.password || generatePassword();
  if (!email) return { ok: false, reason: "no email on file" };

  const inAny = async (sel) => {
    for (const f of page.frames()) {
      for (const c of await f.$$(sel).catch(() => [])) {
        if (await c.isVisible().catch(() => false)) return c;
      }
    }
    return null;
  };
  const press = async (re) => {
    for (const f of page.frames()) {
      const b = f.locator('button, a, input[type=submit], [role=button]').filter({ hasText: re }).first();
      if (!(await b.isVisible().catch(() => false))) continue;
      // Never a third party's or single sign-on button, whatever it is drawn as (ukgflow.mjs).
      if (THIRD_PARTY.test((await b.innerText().catch(() => "")) || (await b.getAttribute("value").catch(() => "")) || "")) continue;
      await b.click({ timeout: 5000 }).catch(() => {});
      return true;
    }
    return false;
  };
  const said = async () => {
    let t = "";
    for (const f of page.frames()) t += " " + ((await f.evaluate(() => (document.body?.innerText ?? "").slice(0, 2500)).catch(() => "")) || "");
    return t.replace(/\s+/g, " ").toLowerCase();
  };
  // The human checks loaded on the screen: frames, scripts and widgets (ukgflow.mjs HUMAN_CHECK).
  const humanChecks = async () => {
    const seen = new Set();
    for (const f of page.frames()) {
      if (HUMAN_CHECK.test(f.url())) seen.add(f.url().match(HUMAN_CHECK)[0].toLowerCase());
      const inPage = await f.evaluate(() => [...Array.from(document.scripts).map((x) => x.src), ...Array.from(document.querySelectorAll("[class*=captcha i], [id*=captcha i], [data-sitekey], [data-captcha-provider]")).map((e) => `captcha ${e.className}`)].join(" ")).catch(() => "");
      for (const m of String(inPage).matchAll(new RegExp(HUMAN_CHECK.source, "gi"))) seen.add(m[0].toLowerCase());
    }
    return [...seen];
  };
  // What the screen is (ukgflow.mjs ukgStep): a human check, a lock, a refused code, a code asked for…
  const screenStep = async () => {
    const inputs = [];
    for (const f of page.frames()) {
      const one = await f.evaluate(() => Array.from(document.querySelectorAll("input")).filter((i) => { const b = i.getBoundingClientRect(); return b.width > 0 && b.height > 0 && i.type !== "hidden"; }).map((i) => `${i.type}:${i.name || i.id || i.getAttribute("autocomplete") || ""}`)).catch(() => []);
      inputs.push(...one);
    }
    return ukgStep({ text: await said(), inputs, checks: await humanChecks() });
  };
  // Why the flow stopped on its own rule, if it did.
  const STOP = { why: null };
  // An emailed code: read only from the person's own mailbox, typed once.
  const codeStep = async (since) => {
    const code = await waitForVerificationCode(LOGIN_HOST.at ?? hostOf(where) ?? "ukg", job.company, 4, 8000, since);
    if (!code) { STOP.why = "no_code"; return false; }
    UKG_TEST.codeRead = true;
    const box = await inAny('input[name*=code i], input[id*=code i], input[autocomplete=one-time-code], input[inputmode=numeric]');
    if (!box) { STOP.why = "no_code"; return false; }
    await box.fill(code, { timeout: 4000 }).catch(() => {});
    if (!(await press(/^\s*(continue|verify|submit|next)\s*$/i))) await box.press("Enter").catch(() => {});
    await page.waitForTimeout(5000);
    const step = await screenStep();
    console.log(`    after the emailed code, the board stands: ${step ?? "moved on"}`);
    if (step === "wrong_code" || step === "locked" || step === "human_check") { STOP.why = step; return false; }
    if (step === "code") { STOP.why = "wrong_code"; return false; }
    return true;
  };

  await form.getByText(/^\s*sign in\s*$/i).first().click({ timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(3500);
  let pass = await inAny('input[type=password]');
  if (!pass) return { ok: false, reason: "its sign-in showed no password box" };
  // A human check on the sign-in: stopped before anything is typed.
  if ((await screenStep()) === "human_check") { UKG_TEST.humanCheck = true; console.log("    its sign-in carries a human check; nothing typed"); return { ok: false, reason: "human_check" }; }
  {
    const loginAt = page.frames().map((f) => f.url()).find((u) => /\/u\/(login|signup|reset)/i.test(u));
    if (loginAt) LOGIN_HOST.at = hostOf(loginAt);
    console.log(`    its sign-in lives on ${LOGIN_HOST.at === hostOf(where) ? "the board's own host" : "another host than the board's"}`);
    // Every board that signs in there shares the one account.
    if (LOGIN_HOST.at && LOGIN_HOST.at !== hostOf(where)) {
      key = LOGIN_HOST.at;
      const shared = (await db(`site_accounts?host=eq.${encodeURIComponent(key)}&select=*`).catch(() => [])) ?? [];
      existing = shared[0] ?? null;
      password = existing?.password || generatePassword();
    }
  }

  const stands = async () => {
    const t = (await said()).replace(/\S+@\S+/g, "[address]").replace(/\d/g, "#");
    const at = page.frames().map((f) => { try { const u = new URL(f.url()); return /ultipro|ukg/i.test(u.hostname) ? u.pathname.split("/").filter(Boolean).map((x) => (x.length > 22 ? "#" : x)).slice(-2).join("/") : null; } catch { return null; } }).filter(Boolean);
    return { at, says: (t.match(/[^.]{0,70}(verif|confirm|activat|sent|check your|welcome|sign out|log out|my (profile|presence|applications)|incorrect|invalid|wrong)[^.]{0,70}/g) ?? []).slice(0, 4) };
  };
  // The board's mail comes from UKG's own hosts, not the board's.
  const mailLink = async (kind, tries = 2) => {
    const loginAt = page.frames().map((f) => f.url()).find((u) => /\/u\/(login|signup|reset)/i.test(u));
    if (loginAt) LOGIN_HOST.at = hostOf(loginAt);
    for (const h of [...new Set([LOGIN_HOST.at, hostOf(where)].filter(Boolean))]) {
      const link = await waitForVerificationLink(h, tries, 6000, kind).catch(() => null);
      if (link) {
        try { const u = new URL(link); console.log(`    its ${kind} mail's link is on ${u.hostname.split(".").slice(-2).join(".")}/${u.pathname.split("/").filter(Boolean)[0] ?? ""}`); } catch {}
        return link;
      }
    }
    return null;
  };
  const shapeNow = async () => {
    const out = [];
    for (const f of page.frames()) {
      const one = await f.evaluate(() => {
        const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
        return {
          inputs: Array.from(document.querySelectorAll("input")).filter(on).filter((i) => i.type !== "hidden").map((i) => `${i.type}:${(i.name || i.id || "").slice(0, 20)}`).slice(0, 8),
          buttons: Array.from(document.querySelectorAll("button, input[type=submit], a[role=button]")).filter(on).map((b) => (b.innerText || b.value || "").replace(/\s+/g, " ").trim().slice(0, 30)).filter(Boolean).slice(0, 8),
        };
      }).catch(() => null);
      if (one && (one.inputs.length || one.buttons.length)) out.push(one);
    }
    return out.slice(0, 3);
  };
  // Back at the posting: does it still say Sign In and offer nothing to apply with?
  const stillWalled = async () => {
    await page.goto(job.apply_url || job.url, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
    await page.waitForTimeout(7000);
    // What the posting offers now, by its short words: a way to apply means
    // the board knows who this is, whatever else is printed on it.
    let words = [];
    for (const f of page.frames()) {
      const w = await f.evaluate(() => {
        const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
        return Array.from(document.querySelectorAll("a, button, [role=button], input[type=button], input[type=submit]")).filter(on).map((e) => (e.innerText || e.value || "").replace(/\s+/g, " ").trim()).filter((t) => t && t.length < 24);
      }).catch(() => []);
      words = words.concat(w);
    }
    const kinds = words.filter((t) => /apply|sign|log ?out|account|profile|presence|welcome|my /i.test(t)).map((t) => t.replace(/welcome,?\s+.*/i, "Welcome [name]")).filter((t, i, a) => a.indexOf(t) === i).slice(0, 10);
    console.log(`    back at the posting it offers: ${JSON.stringify(kinds)} among ${words.length} thing(s) to press`);
    if (words.some((t) => /^apply( now| for this (job|position))?$/i.test(t)) || words.some((t) => /^(sign|log) ?out$/i.test(t))) return null;
    for (const f of page.frames()) {
      const b = f.getByText(/^\s*sign in\s*$/i).first();
      if (await b.isVisible().catch(() => false)) return f;
    }
    return null;
  };
  const signIn = async () => {
    const user = await inAny('input[name=username], input[name=email], input[type=email], input[type=text]');
    const pw = await inAny('input[type=password]');
    if (!user || !pw) return false;
    await user.fill(email, { timeout: 4000 }).catch(() => {});
    await pw.fill(password, { timeout: 4000 }).catch(() => {});
    const since = Date.now();
    if (!(await press(/^\s*(sign in|log in|continue)\s*$/i))) await pw.press("Enter").catch(() => {});
    await page.waitForTimeout(6000);
    console.log(`    after its sign-in, the board stands: ${JSON.stringify(await stands())}`);
    const step = await screenStep();
    if (step === "locked" || step === "human_check") { STOP.why = step; return false; }
    if (step === "code" && !(await codeStep(since))) return false;
    return !(await inAny('input[type=password]'));
  };

  if (existing) {
    if (await signIn()) {
      console.log("    signed in to this board's account");
      return { ok: true, key };
    }
    // Locked, a human check, or a refused code: stopped here, nothing reset, nothing made again.
    if (STOP.why) { if (STOP.why === "human_check") UKG_TEST.humanCheck = true; console.log(`    this board's sign-in stopped: ${STOP.why}`); return { ok: false, reason: STOP.why }; }
    // A second visit with the saved account (the controlled test): signed in or not, nothing else tried.
    if (signInOnly) return { ok: false, reason: "the saved account did not sign in" };
    const why = (await said()).match(/(wrong|incorrect|invalid)[^.]{0,60}/)?.[0] ?? "the sign-in did not go through";
    console.log(`    this board's saved account did not sign in: ${why}`);
    // An account made and never confirmed: its activation mail, if one came.
    const act = null;
    if (act) {
      const tab = await page.context().newPage();
      await tab.goto(act, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
      await tab.waitForTimeout(5000);
      await tab.close().catch(() => {});
      if (await signIn()) { console.log("    signed in after its activation link"); return { ok: true, key }; }
    }
    // The board's own "Create or reset your password", for the account this
    // bot made there: a link is mailed, and a new password set through it.
    // Only where the person allowed recovery in Settings, as below: the
    // board's reset is asked for at most once a run and once a week.
    const mayReset = process.env.UKG_RESET === "1" && ukgRecovery({ allowed: profile.account_recovery, triedThisRun: RESET_TRIED.has(key), recent: !(await resetNotRecent(key)) }).go;
    if (mayReset) RESET_TRIED.add(key);
    if (mayReset && (await press(/create or reset your password|forgot (your )?password|reset (your )?password/i))) {
      await page.waitForTimeout(3500);
      console.log(`    its reset screen: ${JSON.stringify(await shapeNow())}`);
      const box = await inAny('input[name=email], input[type=email], input[name=username], input[type=text]');
      if (box) {
        await box.fill(email, { timeout: 4000 }).catch(() => {});
        if (!(await press(/^\s*(continue|send|submit|reset( password)?|send (reset )?(email|link))\s*$/i))) await box.press("Enter").catch(() => {});
        await page.waitForTimeout(5000);
        console.log(`    after asking for a reset, the board stands: ${JSON.stringify(await stands())}`);
        const link = await mailLink("reset", 3);
        if (link) {
          const fresh = generatePassword();
          await page.goto(link, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
          await page.waitForTimeout(4500);
          console.log(`    its new-password screen: ${JSON.stringify(await shapeNow())}`);
          let typed = 0;
          for (const f of page.frames()) {
            for (const c of await f.$$('input[type=password]').catch(() => [])) {
              if (await c.isVisible().catch(() => false)) { await c.fill(fresh, { timeout: 4000 }).catch(() => {}); typed++; }
            }
          }
          if (typed) {
            await saveAccount(key, email, fresh, "pending_verification", job.id, "a new password being set through the board's own reset");
            if (!(await press(/^\s*(continue|reset password|save|submit|set password|change password|confirm)\s*$/i))) await page.keyboard.press("Enter").catch(() => {});
            await page.waitForTimeout(6000);
            console.log(`    after the new password, the board stands: ${JSON.stringify(await stands())}`);
            const wall = await stillWalled();
            if (!wall) { await saveAccount(key, email, fresh, "active", job.id, "password reset through the board; signed in"); return { ok: true, key }; }
            await wall.getByText(/^\s*sign in\s*$/i).first().click({ timeout: 6000 }).catch(() => {});
            await page.waitForTimeout(3500);
            const user = await inAny('input[name=username], input[name=email], input[type=email], input[type=text]');
            const pw = await inAny('input[type=password]');
            if (user && pw) {
              await user.fill(email, { timeout: 4000 }).catch(() => {});
              await pw.fill(fresh, { timeout: 4000 }).catch(() => {});
              if (!(await press(/^\s*(sign in|log in|continue)\s*$/i))) await pw.press("Enter").catch(() => {});
              await page.waitForTimeout(6000);
              console.log(`    after signing in with the new password: ${JSON.stringify(await stands())}`);
              if (!(await inAny('input[type=password]'))) {
                await saveAccount(key, email, fresh, "active", job.id, "password reset through the board; signed in");
                return { ok: true, key };
              }
            }
          }
        }
      }
    }
    // Refused, and no reset mail: the board may hold no such account at
    // all. Its sign-up is gone through again, with the same saved password,
    // and what the board answers is read.
    console.log("    refused, and its reset brought no mail; going through its sign-up again");
    const again = await stillWalled();
    if (!again) return { ok: true, key };
    await again.getByText(/^\s*sign in\s*$/i).first().click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(3500);
  }

  // No account yet: its sign-up, an email and a password. In the owner's controlled test, one a run.
  if (signInOnly) return { ok: false, reason: "no saved account to sign in with" };
  if (UKG_ACCOUNT_RULE().test) {
    if (UKG_TEST.made) return { ok: false, reason: "the controlled test makes one account a run" };
    UKG_TEST.made = true;
  }
  if (!(await press(/^\s*sign up\s*$/i))) return { ok: false, reason: "no way to sign up was shown" };
  await page.waitForTimeout(3500);
  const mail = await inAny('input[name=email], input[type=email], input[type=text]');
  pass = await inAny('input[type=password]');
  if (!mail || !pass) return { ok: false, reason: "its sign-up showed no email and password boxes" };
  if ((await screenStep()) === "human_check") { UKG_TEST.humanCheck = true; console.log("    its sign-up carries a human check; nothing typed"); return { ok: false, reason: "human_check" }; }
  await mail.fill(email, { timeout: 4000 }).catch(() => {});
  await pass.fill(password, { timeout: 4000 }).catch(() => {});
  // Saved before it is sent: an account made and not remembered is one
  // nobody can ever sign in to.
  await saveAccount(key, email, password, "pending_verification", job.id, "being registered on this UKG board");
  const signupSent = Date.now();
  if (!(await press(/^\s*(continue|sign up|create account|register)\s*$/i))) await pass.press("Enter").catch(() => {});
  await page.waitForTimeout(4000);
  {
    // A human check, a lock, or a code it has emailed (ukgflow.mjs).
    const step = await screenStep();
    if (step === "human_check" || step === "locked") {
      if (step === "human_check") UKG_TEST.humanCheck = true;
      console.log(`    after its sign-up: ${step}; stopped`);
      await saveAccount(key, email, password, "pending_verification", job.id, `sign-up stopped: ${step === "human_check" ? "a human check" : "the board says the account is locked"}`);
      return { ok: false, reason: step };
    }
    if (step === "code") {
      console.log("    its sign-up asks for the code it emailed; reading it from the person's own mailbox");
      if (!(await codeStep(signupSent))) {
        await saveAccount(key, email, password, "pending_verification", job.id, `registered; its emailed code ${STOP.why === "no_code" ? "did not arrive" : "was refused"}`);
        return { ok: false, reason: STOP.why };
      }
    }
  }
  // What the board answers while this goes on: each thing sent to it, by
  // its kind and its last word, and how it was answered. And whether a
  // human check is loaded on these pages at all.
  const answers = [];
  const onResponse = (r) => {
    try {
      const q = r.request();
      if (q.method() === "GET" && !/register|signup|authcode|callback|authorize|resume/i.test(r.url())) return;
      const u = new URL(r.url());
      if (!/ultipro|ukg|auth0/i.test(u.hostname)) return;
      answers.push(`${q.method()} ${u.pathname.split("/").filter(Boolean).map((x) => (x.length > 22 || /\d{4}/.test(x) ? "#" : x)).slice(-2).join("/")} ${r.status()}`);
    } catch {}
  };
  page.on("response", onResponse);
  const checks = async () => {
    const seen = new Set();
    for (const f of page.frames()) {
      if (/recaptcha|hcaptcha|turnstile|datadome|perimeterx|arkoselabs|captcha/i.test(f.url())) seen.add(f.url().match(/recaptcha|hcaptcha|turnstile|datadome|perimeterx|arkoselabs|captcha/i)[0].toLowerCase());
      const inPage = await f.evaluate(() => Array.from(document.scripts).map((x) => x.src).join(" ")).catch(() => "");
      for (const m of inPage.matchAll(/recaptcha|hcaptcha|turnstile|datadome|perimeterx|arkoselabs/gi)) seen.add(m[0].toLowerCase());
    }
    return [...seen];
  };
  console.log(`    human checks loaded on its sign-up: ${JSON.stringify(await checks())}`);
  // What follows its sign-up is the board's own registration: a first name,
  // a last name and a box to agree to its terms. Left alone, the board drops
  // the half-made account and goes back to its front page.
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(1000);
    if (!page.frames().some((f) => /\/AuthCode\/Register/i.test(f.url()))) continue;
    // The registration is a dialog the board draws over itself: its address
    // is the board's own a few seconds later, and what was typed before
    // then is drawn over. It is let settle first.
    for (let j = 0; j < 12 && page.frames().some((f) => /\/AuthCode\/Register/i.test(f.url())); j++) await page.waitForTimeout(1000);
    await page.waitForTimeout(3000);
    console.log(`    its registration page: ${JSON.stringify(await shapeNow())}; human checks loaded: ${JSON.stringify(await checks())}`);
    if ((await humanChecks()).length) { console.log("    its registration carries a human check; nothing typed"); return { ok: false, reason: "human_check" }; }
    const first = await inAny('input[name*=first i], input[id*=first i]');
    const last = await inAny('input[name*=last i], input[id*=last i]');
    const names = String(profile.full_name ?? "").trim().split(/\s+/);
    if (first) await first.fill(profile.first_name || names[0] || "", { timeout: 4000 }).catch(() => {});
    if (last) await last.fill(profile.last_name || names.slice(1).join(" ") || "", { timeout: 4000 }).catch(() => {});
    for (const f of page.frames()) {
      for (const c of await f.$$('input[type=checkbox]').catch(() => [])) {
        if (!(await c.isVisible().catch(() => false))) continue;
        if (!(await c.isChecked().catch(() => false))) await c.check({ force: true, timeout: 3000 }).catch(() => c.click({ force: true }).catch(() => {}));
      }
    }
    const tel = await inAny('input[name*=phone i], input[type=tel]');
    if (tel) {
      await tel.click({ timeout: 3000 }).catch(() => {});
      await page.keyboard.type(String(profile.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""), { delay: 40 }).catch(() => {});
    }
    await page.waitForTimeout(500);
    let sent = await press(/^\s*(register|continue|submit|create( my)? account|save|next|sign up|done|finish|complete)\s*$/i);
    if (!sent) {
      // Not a button by its tag: whatever on the page reads as the way on.
      for (const f of page.frames()) {
        const hit = await f.evaluate(() => {
          const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
          const all = Array.from(document.querySelectorAll("a, button, input, span, div, [role=button], [data-automation]")).filter(on);
          const says = (e) => (e.innerText || e.value || "").replace(/\s+/g, " ").trim();
          const one = all.filter((e) => /^(register|continue|submit|create( my)? account|save|next|sign up|done|finish|complete)$/i.test(says(e))).pop();
          if (one) { one.click(); return says(one); }
          return { offered: all.map(says).filter((t) => t && t.length < 26).filter((t, i, a) => a.indexOf(t) === i).slice(0, 14) };
        }).catch(() => null);
        if (typeof hit === "string") { sent = true; console.log(`    pressed "${hit}"`); break; }
        if (hit?.offered?.length) console.log(`    its registration page offers: ${JSON.stringify(hit.offered)}`);
      }
    }
    if (!sent && last) await last.press("Enter").catch(() => {});
    console.log(`    its registration: name ${first && last ? "typed" : "boxes not found"}, agreement ticked, ${sent ? "sent" : "sent with Enter"}`);
    await page.waitForTimeout(6000);
    console.log(`    after its registration the board stands: ${JSON.stringify(await stands())}`);
    break;
  }
  page.off("response", onResponse);
  console.log(`    what the board answered: ${JSON.stringify(answers.slice(-14))}`);
  {
  }
  {
    const trail = [];
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(1200);
      const st = await stands();
      const mark = `${(st.at[0] ?? "?")}${st.says.length ? " | " + st.says[0].slice(0, 70) : ""}`;
      if (trail[trail.length - 1] !== mark) trail.push(mark);
    }
    console.log(`    its sign-up went: ${JSON.stringify(trail)}`);
  }
  const after = await said();
  const stillAsks = !!(await inAny('input[type=password]'));
  const shape = {
    stillAsks,
    exists: /already (exists|registered|in use)|user already/.test(after),
    verify: /verify your email|verification (email|link|code)|check your (email|inbox)|confirm your email|sent (you )?an? (email|link)|activate your/.test(after),
    accept: /\b(accept|authorize|allow)\b/.test(after),
  };
  console.log(`    after its sign-up: ${JSON.stringify(shape)}`);
  console.log(`    and the board stands: ${JSON.stringify(await stands())}`);
  if (shape.exists) {
    // Recovered through the person's own mailbox, where they have allowed it
    // (profile.account_recovery), at most once a week for this board: the
    // board's own "forgot password", its link read from their inbox, a new
    // password saved sealed, and the sign-in done again with it.
    let asked = false;
    const recovery = ukgRecovery({ allowed: profile.account_recovery, triedThisRun: RESET_TRIED.has(key), recent: !(await resetNotRecent(key)) });
    if (!recovery.go) console.log(`    UKG holds an account under this email; no password reset asked (${recovery.why === "off" ? "account recovery is switched off in Settings" : recovery.why})`);
    if (recovery.go) {
      RESET_TRIED.add(key);
      asked = true;
      console.log("    UKG holds an account under this email; asking UKG for a password reset to the person's own mailbox (they allowed account recovery)");
      const fresh = generatePassword();
      await saveAccount(key, email, password, "failed", job.id, "password reset requested through the portal's own email link");
      await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
      await page.waitForTimeout(2500);
      await press(/^\s*(sign\s*in|log\s*in)\s*$/i);
      await page.waitForTimeout(3000);
      if (await resetPassword(page, key, email, fresh)) {
        await saveAccount(key, email, fresh, "active", job.id, "password reset through the portal's own email link");
        await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
        await page.waitForTimeout(2500);
        return await ukgAccount(page, form, profile, job);
      }
      console.log("    UKG's password reset did not go through");
    }
    await saveAccount(key, email, password, "failed", job.id, `the board says an account already exists under this email${asked ? "; password reset requested through the portal's own email link, and it did not go through" : ""}`);
    // Switched off: the person is told where their switch is, not left to
    // guess why an account they hold was not used.
    if (recovery.why === "off") return { ok: false, reason: "recovery_off" };
    return { ok: false, reason: "the board says an account already exists under this email" };
  }
  if (shape.accept) await press(/^\s*(accept|authorize|allow|continue)\s*$/i);
  if (shape.verify) {
    const link = await mailLink("activate", 4);
    if (!link && !shape.verify) {
      // nothing asked for and nothing mailed: on to the proof below
    } else if (link) {
      const tab = await page.context().newPage();
      await tab.goto(link, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
      await tab.waitForTimeout(4000);
      await tab.close().catch(() => {});
      console.log("    opened the board's verification link");
    } else {
      await saveAccount(key, email, password, "pending_verification", job.id, "registered; its verification email had not arrived");
      return { ok: false, reason: "registered, and its verification email had not arrived yet" };
    }
  }
  if (stillAsks && !shape.verify) {
    return { ok: false, reason: `its sign-up did not go through: ${after.match(/(password|email)[^.]{0,80}(must|should|invalid|required|least)[^.]{0,60}/)?.[0] ?? "no reason shown"}`.slice(0, 200) };
  }
  // Proof, at the posting itself: registered is not the same as signed in.
  const wall = await stillWalled();
  if (wall) {
    await wall.getByText(/^\s*sign in\s*$/i).first().click({ timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(3500);
    if (!(await inAny('input[type=password]')) ) {
      // The sign-in went straight through on the session it already has.
      await page.waitForTimeout(4000);
    } else if (!(await signIn())) {
      await saveAccount(key, email, password, "pending_verification", job.id, "registered; the board would not yet sign it in");
      return { ok: false, reason: "registered, and the board would not yet sign it in" };
    }
  }
  await saveAccount(key, email, password, "active", job.id, "registered on this UKG board");
  console.log("    registered an account on this board");
  return { ok: true, key };
}

// Whether UKG's sign-in has been looked at in this run.
const UKG_LOOKED = { done: false };
// Jobs whose phone box has been typed into again, key by key, once.
const RETYPED = new Set();

// Previous employers' street addresses (employerhistory.mjs): the person's
// stored rows, read once a round; null until read, { rows: null } where the
// table is not there yet (every such box then stays the person's).
const HISTORY = { rows: undefined, roles: [], enriched: new Set() };
// Why a posting's previous-employer address waits for the person, by job.
const HISTORY_WAIT = new Map();
// Jobs whose work-history block shape has been logged (once each).
const HISTORY_SHAPES = new Set();

/** For the self-test: the next case reads the person's roles and stored addresses afresh. */
export function resetEmployerHistory() {
  HISTORY.rows = undefined;
  HISTORY.roles = [];
  HISTORY.enriched = new Set();
  HISTORY_WAIT.clear();
  ROLES = undefined;
  ROLE_ROWS = [];
}

/** The employer's own site from the catalogue (never a hiring system's host), or null. */
async function employerSite(role) {
  const name = String(role?.employer ?? "").replace(/[%*,()]/g, " ").trim();
  if (!name) return null;
  const rows = (await db(`company_candidates?select=name,resolved_url,careers_url&name=ilike.${encodeURIComponent(name)}&limit=5`).catch(() => [])) ?? [];
  for (const r of rows) {
    if (employerKey(r.name) !== role.key) continue;
    for (const u of [r.careers_url, r.resolved_url]) {
      if (!u || vendorHost(u)) continue;
      try { return new URL(u).hostname; } catch { /* not an address */ }
    }
  }
  return null;
}

/** A page of an employer's own site, read once and politely (its robots.txt kept to). */
const ROBOTS_SEEN = new Map();
async function employerPage(url) {
  const host = new URL(url).hostname;
  if (!ROBOTS_SEEN.has(host)) {
    const r = await fetch(`https://${host}/robots.txt`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
    ROBOTS_SEEN.set(host, r && r.ok ? parseRobots(await r.text().catch(() => "")) : null);
  }
  const rules = ROBOTS_SEEN.get(host);
  if (rules && !robotsAllow(rules, url)) return { status: 0, text: "" };
  const res = await fetch(url, { headers: { "User-Agent": CONTEXT_OPTIONS.userAgent, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8000) });
  return { status: res.status, text: res.status === 200 ? (await res.text()).slice(0, 1_500_000) : "" };
}

/**
 * The person's previous employers' addresses, read once a round; the employer
 * a form's block names is looked up once a round (its own site, bounded in
 * time) where nothing is stored for it yet.
 */
async function historyAddresses(profile, job, employerName = "") {
  if (HISTORY.rows === undefined) {
    await allRoles().catch(() => "");
    const latest = await workHistory(profile, job).catch(() => null);
    HISTORY.roles = rolesFrom(ROLE_ROWS, latest?.company ? [{ name: latest.company, position: latest.title }] : []);
    HISTORY.rows = await loadStored(db).catch(() => null);
    if (HISTORY.rows === null) console.log(`    employer history: the private address table is not there yet; every previous employer's address stays the person's (${HISTORY.roles.length} role(s) on file)`);
  }
  if (HISTORY.rows === null) return HISTORY;
  const key = employerKey(employerName);
  if (key && !HISTORY.enriched.has(key) && HISTORY.roles.some((r) => r.key === key)) {
    HISTORY.enriched.add(key);
    const save = (row) => db("employer_addresses?on_conflict=user_id,employer_key,branch_key", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: JSON.stringify(row) });
    const cacheOf = async (k) => (await db(`employer_places?employer_key=eq.${encodeURIComponent(k)}&select=street,city,region,postal_code,name,sources,verified&limit=60`).catch(() => [])) ?? [];
    const c = await enrich(HISTORY.roles, HISTORY.rows, { siteOf: employerSite, fetchText: employerPage, save, cacheOf, only: key, log: console.log }).catch((e) => { console.log(`    employer history: not enriched (${String(e?.message ?? e).slice(0, 60)})`); return null; });
    if (c) console.log(`    employer history: ${c.roles} role(s); ${c.stored} already stored, ${c.resolved} resolved from the person's own role information, ${c.asked} asked of the person, ${c.fromCache} from the shared cache, ${c.noSite} with no site of the employer's own; ${c.pagesRead} page(s) read`);
    HISTORY.rows = (await loadStored(db).catch(() => HISTORY.rows)) ?? HISTORY.rows;
  }
  return HISTORY;
}

/**
 * A previous employer's address box: given only what the person confirmed
 * or what their own town settled; otherwise left empty and the reason kept
 * for the posting's stop note.
 */
async function fillHistoryBox(page, el, block, label, profile, job) {
  const id = await el.getAttribute("id").catch(() => null);
  const kind = addressKind(id, label);
  if (!kind) return { ok: false, how: "not an address box" };
  if (kind === "country") return { ok: false, how: "the page's own country left as it is" };
  const h = await historyAddresses(profile, job, block.employer);
  const tag = block.employer ? employerTag(block.employer) : "an employer not named in the block";
  const wait = (why) => {
    const set = HISTORY_WAIT.get(job.id) ?? new Set();
    set.add(`${tag}: ${why}`);
    HISTORY_WAIT.set(job.id, set);
    return { ok: false, how: `left for the person (${why})` };
  };
  if (h.rows === null) return wait("no confirmed address on file yet");
  const got = addressFor(h.rows, h.roles, block.employer, kind === "city" ? "" : block.city);
  if (!got.address) return wait(got.why);
  const a = got.address;
  const want = { line: a.street, line2: a.street2, city: a.city, zip: a.zip, pick: a.state }[kind];
  if (!want) return { ok: false, how: "nothing on file for this box" };
  if (kind === "pick") return fillBox(page, el, "pick", want);
  await el.fill("", { timeout: 3000 }).catch(() => {});
  return fillBox(page, el, "line", want);
}

/**
 * "How many accounts were in your most recent book?" over "Under 50",
 * "50 to 150", "150 to 300", "300+": a list that is nothing but sizes.
 *
 * Asked on a day the model is not answering. Where the question is plainly
 * about years of work, the years on file choose the line they fall on. For
 * any other count, the smallest line is taken — the one claim on the list
 * that cannot overstate anything — and it is printed as assumed.
 */
/**
 * "Which of the following automotive repairs have you done hands-on?" over a
 * list of kinds of work, on a day the model is not answering.
 *
 * The line whose own words the resume uses is the one taken. Where the
 * resume uses none of them and the list has a line for exactly that —
 * "None of the above", "No experience" — that line is taken, which is the
 * resume's answer and not a guess. A list with neither is left alone.
 */
function evidenceOption(question, options, resume, { onlyNamed = false } = {}) {
  const q = String(question ?? "").toLowerCase();
  if (!/\b(which|what|where|do you (have|hold)|have you|select|in what|all that apply|any of (these|the following))\b/.test(q)) return null;
  if (options.length < 2 || options.length > 40) return null;
  // A yes or a no is not a list of things the resume could name: "Do you
  // have a valid driver's license?" over Yes / No was answered No because
  // "Yes" names nothing. The person's to answer.
  if (options.every((o) => /^\s*(yes|no|y|n|true|false)\b/i.test(String(o)))) return null;
  const text = String(resume ?? "").toLowerCase();
  if (!text.trim()) return null;
  const STOP = /^(with|from|that|this|have|been|work|worked|working|experience|years?|other|some|none|above|following|and\/or|such|like|using|including|general|basic|related)$/;
  const isNone = (o) => /^\s*(none|no\b|not applicable|n\/a|i have not|i do not|i don'?t|neither)/i.test(o) || /none of (the|these)|no (prior |previous |formal )?experience/i.test(o);
  let best = null;
  let bestHits = 0;
  for (const o of options) {
    if (isNone(o)) continue;
    const words = String(o).toLowerCase().split(/[^a-z0-9+#]+/).filter((w) => w.length > 3 && !STOP.test(w));
    if (!words.length) continue;
    const hits = words.filter((w) => text.includes(w.replace(/(ing|s)$/, ""))).length;
    if (hits * 2 >= words.length && hits > bestHits) { best = o; bestHits = hits; }
  }
  // With onlyNamed (every free model spent), the line the resume names, and
  // never "None" for a resume that names none: that is a guess about them.
  const pick = best ?? (onlyNamed ? null : options.find(isNone)) ?? null;
  if (pick) console.log(`    assumed "${String(pick).slice(0, 24)}" for "${q.slice(0, 50)}" (${best ? "the resume's own words" : "the resume shows none of them"})`);
  return pick;
}

function rangeOption(question, options, profile, { onlyKnown = false } = {}) {
  const q = String(question ?? "").toLowerCase();
  if (!/\bhow (many|much|long)\b|\bnumber of\b|\byears? of\b|\bsize of\b/.test(q)) return null;
  const spans = options.map((o) => {
    const t = String(o).toLowerCase().replace(/,/g, "");
    const n = (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (!n.length) return /^(none|no experience)\b/.test(t.trim()) ? [0, 0] : null;
    if (/\b(under|less than|fewer than|below|up to)\b|^\s*</.test(t)) return [0, n[0]];
    if (/\+|\b(or more|more than|over|above|at least)\b|>/.test(t)) return [n[0], Infinity];
    return n.length >= 2 ? [n[0], n[1]] : [n[0], n[0]];
  });
  if (spans.length < 2 || spans.some((x) => !x)) return null;
  const years = Number(profile?.years_experience ?? 0);
  let i = -1;
  if (years && /\b(total|overall|professional|work(ing)?)\b[^?]{0,20}\bexperience\b|years? of experience do you have\s*\??\s*$/.test(q)) {
    i = spans.findIndex(([lo, hi]) => years >= lo && years <= hi);
  }
  // With onlyKnown (every free model spent), the years on file or nothing:
  // the most modest line is an assumption about them.
  if (i < 0 && onlyKnown) return null;
  if (i < 0) i = spans.reduce((best, x, k) => (x[0] < spans[best][0] || (x[0] === spans[best][0] && x[1] < spans[best][1]) ? k : best), 0);
  console.log(`    assumed "${String(options[i]).slice(0, 24)}" for "${q.slice(0, 50)}"`);
  return options[i];
}

// A model's pick from a list, kept for the same person, the same question,
// the exact same list and, where the question is about the employer, the
// same employer (options.mjs pickKey): the next form that asks it that way
// is answered without the model. Never reused for another list, another
// employer's question about itself, or another person; never kept from
// before the person's record last changed, nor for more than 60 days. Read
// once a run (answer_picks, migration 20261129140000; without the table,
// for this run only). The key is a hash: no question is stored with it.
const PICKS = new Map();
let PICKS_TABLE = true;
// Per posting: list questions that needed the free model while every free
// model was at its limit. The posting then waits with AI_SPENT_MARK in its
// note, and is offered again once later (requeueStaleParked).
const AI_LEFT = new Map();
const AI_SPENT_MARK = "[waiting on the free model allowance]";
function pickKeyFor(q, options, job) {
  return pickKey({ question: q, options, company: job?.company ?? "", person: process.env.AP_ACT_AS || "owner", employerSpecific: isEmployerSpecific(q, job?.company) });
}
async function loadPicks(since) {
  const rows = await allRows(db, `answer_picks?created_at=gte.${encodeURIComponent(new Date(since).toISOString())}&select=pick_key,answer&order=pick_key.asc`, 8000).catch(() => { PICKS_TABLE = false; return []; });
  for (const r of rows ?? []) if (r?.pick_key && r?.answer) PICKS.set(String(r.pick_key), String(r.answer));
  return PICKS.size;
}
async function keepPick(k, answer) {
  PICKS.set(k, answer);
  if (!PICKS_TABLE || DRY_RUN) return;
  await db("answer_picks?on_conflict=user_id,pick_key", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ pick_key: k, answer: String(answer).slice(0, 300), created_at: new Date().toISOString() }]),
  }).catch(() => { PICKS_TABLE = false; });
}

/**
 * The lines to choose for several list questions of one page, from the
 * resume: the degree reader first, then a pick kept for this very list,
 * then the model, all the questions it may answer in one call. Returns one
 * entry a question (the list's own line, or null). Where every free model is
 * at its limit, only what the resume's own words settle is taken (the
 * general years in a range, a line the resume names); the rest is left,
 * never guessed, and counted against the posting (AI_LEFT).
 */
async function answerManyFromResume(items, profile, job) {
  const out = items.map(() => null);
  // Where each came from, for the counts: "record" (the resume's own words),
  // "kept" (a pick kept for this very list), "model".
  out.sources = items.map(() => null);
  const resume = job?.tailored_resume || profile?.resume_text;
  const ask = [];
  items.forEach(({ question, options }, i) => {
    const q = String(question ?? "");
    if (!q || NEVER_INFER.test(q) || !resume || !options?.length) return;
    if (NEVER_MODEL.has(topicOf(q, job?.company ?? ""))) return;
    if (/education|degree|highest level|qualification/i.test(q)) {
      const hit = degreeOption(options, resume);
      if (hit) {
        console.log(`    from the resume: "${q.slice(0, 28)}" -> "${hit.slice(0, 26)}"`);
        out[i] = hit;
        out.sources[i] = "record";
        return;
      }
    }
    const kept = PICKS.get(pickKeyFor(q, options, job));
    if (kept && options.some((o) => norm(o) === norm(kept))) {
      used("list pick reused for the same question and the same list");
      out[i] = options.find((o) => norm(o) === norm(kept));
      out.sources[i] = "kept";
      return;
    }
    ask.push(i);
  });
  if (!ask.length) return out;
  // Only what the resume's own words settle; nothing assumed.
  const evidenced = (q, options) => {
    const years = rangeOption(q, options, profile, { onlyKnown: true });
    if (years) return years;
    return evidenceOption(q, options, resume, { onlyNamed: true });
  };
  if (!process.env.GEMINI_API_KEY) {
    for (const i of ask) { out[i] = rangeOption(items[i].question, items[i].options, profile) ?? evidenceOption(items[i].question, items[i].options, resume); out.sources[i] = "record"; }
    return out;
  }
  const spentLeft = (list) => {
    for (const i of list) {
      out[i] = evidenced(String(items[i].question), items[i].options);
      out.sources[i] = "record";
      if (!out[i]) AI_LEFT.set(job?.id ?? "", (AI_LEFT.get(job?.id ?? "") ?? 0) + 1);
    }
    used("list question the free model could not be asked: every one at its limit", list.filter((i) => !out[i]).length);
  };
  if (modelSpent()) { spentLeft(ask); return out; }
  const BATCH = Math.max(1, Math.min(10, Number(process.env.MODEL_PICK_BATCH) || 8));
  for (let at = 0; at < ask.length; at += BATCH) {
    const part = ask.slice(at, at + BATCH);
    if (modelSpent()) { spentLeft(part); continue; }
    used("model asked to pick from a list", part.length);
    used("model call for list picks");
    let replies;
    try {
      replies = await chooseOptions({ items: part.map((i) => ({ question: String(items[i].question), options: items[i].options })), resume, apiKey: process.env.GEMINI_API_KEY });
    } catch (e) {
      // Said, a few times a run: a reader that has stopped answering looks
      // exactly like a resume that does not say, and needs the opposite fix.
      const why = String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 150);
      if (MODEL_FAILURES.size < 3 && !MODEL_FAILURES.has(why)) {
        MODEL_FAILURES.add(why);
        console.log(`    the resume reader failed: ${why}`);
      }
      if (why === "RATE_LIMIT" || modelSpent()) { spentLeft(part); continue; }
      for (const i of part) { out[i] = evidenced(String(items[i].question), items[i].options); out.sources[i] = "record"; }
      continue;
    }
    for (let j = 0; j < part.length; j++) {
      const i = part[j];
      const q = String(items[i].question);
      const reply = replies?.[j];
      if (!reply) continue;
      // Accept it only if it is literally one of the employer's own options.
      // Anything else is the model writing its own answer onto a real
      // application, which is the one thing this must never do.
      const hit = items[i].options.find((o) => norm(o) === norm(reply));
      if (!hit) {
        console.log(`    the resume reader offered "${String(reply).slice(0, 24)}", which is not on the list`);
        continue;
      }
      console.log(`    from the resume: "${q.slice(0, 28)}" -> "${hit.slice(0, 26)}"`);
      out[i] = hit;
      out.sources[i] = "model";
      await keepPick(pickKeyFor(q, items[i].options, job), hit);
      // Remembered, and on the Answers page for the person to correct.
      // Used again only where another list holds this very line
      // (options.mjs chooseByMeaning, "generated"). Never for a question
      // about who the person is, one the law attaches weight to, or one
      // that names this employer.
      try {
        const firm = String(job?.company ?? "").toLowerCase().trim();
        if (!NEVER_INFER.test(q) && !selfIdTopic(q) && !(firm.length > 2 && q.toLowerCase().includes(firm))) {
          await saveGeneratedAnswer(q, hit, "choice");
        }
      } catch { /* an answer not remembered is asked for again; nothing is lost */ }
    }
  }
  return out;
}

/**
 * Fold the differences that make two spellings of the same answer miss.
 *
 * BMS offers "Bachelor’s Degree" with a curly apostrophe. Anyone typing
 * the answer into the panel types a straight one, the match fails, the field
 * stays empty and NOTHING says why — the person is left believing they
 * answered it. Same for stray punctuation, double spaces and smart dashes.
 */
function norm(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[^a-z0-9'+\-/ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A profile stores "NJ"; a dropdown offers "New Jersey". Neither matches the
// other as text, and that is why a state picker came back "no answer on file"
// with New Jersey sitting in its own list.
const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee",
  TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico",
};

/**
 * Answer one of Workday's button-dropdowns — the control that reads
 * "Select One" and opens a listbox.
 *
 * It is a <button>, not a <select>, so the walk over inputs, selects and
 * textareas never sees it and the completeness check calls the form
 * complete. Workday then rejects "Save and Continue" with the widget marked
 * invalid and nothing in the log to say which question it was.
 */
/**
 * Shut any dropdown list that is still open, and make sure it is shut.
 *
 * Escape closes a Workday list only while the focus is inside it. Left open,
 * the list of one question hangs over the next question's button: AIG's
 * "highest level of education" was offered the notice periods from the
 * question above it, and "career returner" was offered the education levels.
 * Worse than a wrong reading, a click aimed at the covered button lands on
 * whatever option of the stale list is on top of it.
 */
async function closePopups(page, form) {
  const open = async () =>
    await form
      .evaluate(() => {
        const shown = (e) => {
          const r = e.getBoundingClientRect();
          const st = getComputedStyle(e);
          return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
        };
        return Array.from(document.querySelectorAll("[role=listbox]")).filter(
          // A listbox drawn in the page as the control itself is not a popup.
          (b) => shown(b) && b.querySelector("[role=option]") && !b.closest("select"),
        ).length;
      })
      .catch(() => 0);

  await page.keyboard.press("Escape").catch(() => {});
  if (!(await open())) return;
  await page.waitForTimeout(250);
  if (!(await open())) return;
  // What a person does: click somewhere that is not the list. Sent to the
  // page body itself, so it cannot land on a link or a button.
  await form
    .evaluate(() => {
      for (const type of ["mousedown", "mouseup", "click"]) {
        document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
      }
    })
    .catch(() => {});
  await page.waitForTimeout(250);
  if (!(await open())) return;
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(250);
}

async function pickFromListbox(page, form, btn, want, label, how = null) {
  // Close whatever is already open first. Clicking a second picker while the
  // first one's list is up opens nothing, and the log filled with "opened no
  // options" for widgets that were perfectly willing to answer.
  await closePopups(page, form);
  await btn.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  // An ordinary click first: it refuses to press through something lying
  // over the button. Forced only when the ordinary one will not land.
  await btn
    .click({ timeout: 1500 })
    .catch(() => btn.click({ timeout: 5000, force: true }).catch(() => {}));

  // Scope the options to THIS widget's popup. Asking the whole form for
  // [role=option] returned another dropdown's leftovers — a state picker was
  // offered "United States of America (+1)" twice, from the phone-code box
  // beside it. The button names its own listbox; fall back to the last
  // visible one only when it does not.
  const owns =
    (await btn.getAttribute("aria-controls").catch(() => null)) ??
    (await btn.getAttribute("aria-owns").catch(() => null));

  const collect = async () => {
    let found = [];
    if (owns) {
      const id = String(owns).replace(/["\\]/g, "");
      found = await form
        .$$(`[id="${id}"] [role=option], [id="${id}"] [data-automation-id="menuItem"]`)
        .catch(() => []);
    }
    if (!found.length) {
      // The popup that belongs to THIS button, judged by where it is on the
      // screen. Taking whichever list happened to be open offered "Phone
      // Device Type" the country-code list — twice — and it very nearly
      // answered the question with a dial code.
      const anchor = await btn.boundingBox().catch(() => null);
      let best = null;
      let bestGap = Infinity;
      for (const box of await form.$$("[role=listbox]").catch(() => [])) {
        if (!(await box.isVisible().catch(() => false))) continue;
        const r = await box.boundingBox().catch(() => null);
        if (!r || !anchor) { best = best ?? box; continue; }
        const gap = Math.abs(r.y - (anchor.y + anchor.height)) + Math.abs(r.x - anchor.x);
        if (gap < bestGap) { bestGap = gap; best = box; }
      }
      if (best) {
        found = await best.$$('[role=option], [data-automation-id="menuItem"]').catch(() => []);
      }
    }
    return found;
  };

  const openList = async (ms) =>
    ((await until(async () => {
      const found = await collect();
      return found.length ? found : null;
    }, ms)) ?? []).slice(0, 60);

  let options = await openList(2500);

  // One more try before giving up: these open late as often as they refuse.
  if (!options.length) {
    await btn.click({ timeout: 4000, force: true }).catch(() => {});
    options = await openList(2000);
  }

  // And a third, by keyboard. "Opened no options" has been reported for
  // widgets that were perfectly willing to answer, and a listbox that
  // ignores a synthetic click will still open to the key a person would
  // press on it.
  if (!options.length) {
    await btn.focus().catch(() => {});
    for (const key of ["Enter", "ArrowDown"]) {
      await page.keyboard.press(key).catch(() => {});
      options = await openList(1200);
      if (options.length) break;
    }
  }

  if (!options.length) {
    console.log(`    picker "${label.slice(0, 30)}" opened no options`);
    await closePopups(page, form);
    return false;
  }

  // Workday renders each option twice and one copy is a hidden twin; a click
  // on that one does nothing while looking like a click that worked.
  const kept = [];
  const texts = [];
  const seenText = new Set();
  for (const o of options) {
    if (!(await o.isVisible().catch(() => false))) continue;
    const t = ((await o.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
    if (!t || seenText.has(t)) continue;
    seenText.add(t);
    kept.push(o);
    texts.push(t);
  }
  options = kept;

  // "NJ" is how a profile stores a state and "New Jersey" is how a dropdown
  // offers it, so a plain substring match finds nothing — and a two-letter
  // code matched loosely is worse than nothing, since "NJ" appears inside
  // other words. Try the code's full name as well as the code itself.
  const target = String(want ?? "").trim().toLowerCase();

  // A yes/no question cannot be answered with anything else, whatever the
  // lookup came back with. This caught "70000" on its way into "in the event
  // an offer of employment is made...", and the next one will be something
  // else; the shape of the list is the check that holds either way.
  const yesNoOnly =
    texts.length <= 4 && texts.every((t) => /^(select one|yes|no|n\/a)$/i.test(t.trim()));
  if (yesNoOnly && target && !/^(yes|no)$/.test(target)) {
    console.log(
      `    picker "${label.slice(0, 30)}" is yes/no but the answer on file is ` +
        `${JSON.stringify(String(want).slice(0, 20))} — left for you`,
    );
    await closePopups(page, form);
    return { offered: ["Yes", "No"] };
  }

  const wanted = [target, STATE_NAMES[String(want ?? "").trim().toUpperCase()]].filter(Boolean);

  // One matcher, shared with the combo path.
  //
  // This had its own, and so never learned the employer-wording fallback:
  // Church & Dwight offers "Church & Dwight Co., Inc. website" and the
  // profile says "Company website", which the combo path resolves and this
  // path left unanswered on an otherwise finished form.
  const picks = texts.map((t, i) => ({ el: options[i], text: t }));
  let idx = -1;
  // What the list's own lines mean, against the record (options.mjs): the
  // line the record settles, before the matcher below, which was made for
  // answers already in the list's words. An answer the model or the rules
  // wrote earlier, for another list perhaps, is never forced into this one;
  // nor is work authorisation, sponsorship, citizenship or a question of
  // two conditions answered from anything but the record and the person.
  if (how?.profile) {
    const read = chooseKnown({ question: label, options: texts, profile: how.profile, posting: how.job ?? {}, want, wantFrom: how.from === "assumed" ? "rules" : how.from, facts: { degree: highestDegree(how.profile?.resume_text ?? "") }, know: knowCtx(how.profile) });
    how.route = read.route;
    if (read.pick) idx = texts.indexOf(read.pick);
    const authoritative = ["compound", "workauth", "sponsorship", "citizenship"].includes(topicOf(label));
    if (idx < 0 && want != null && (how.from === "generated" || (authoritative && read.route === "person"))) {
      console.log(`    picker "${label.slice(0, 30)}": no line of this list means the answer in hand (${read.rule}); left as it is`);
      await closePopups(page, form);
      return { offered: texts.filter((t) => t && !/^select one$/i.test(t)) };
    }
    if (idx >= 0) how.byMeaning = true;
  }
  if (idx < 0) {
    const chosen = bestOption(picks, want, label);
    idx = chosen ? picks.indexOf(chosen) : -1;
  }

  // Nothing on file. Many of these are the legally-neutral declarations where
  // declining is itself an offered answer, and declining is honest; inventing
  // a disability status or an ethnicity on the user's behalf is not.
  // Self-identification that cannot be matched is DECLINED, not guessed.
  //
  // The profile says "I am not a protected veteran". BMS offers "I AM NOT A
  // VETERAN" and "I IDENTIFY AS A VETERAN, JUST NOT A PROTECTED VETERAN" —
  // both satisfy that sentence and they mean different things. Picking one
  // would put a claim about military service on a federal form that the
  // candidate never made. Declining is an answer they are entitled to give,
  // and the question is recorded so they can set it exactly, once.
  if (idx < 0 && DECLINE_BY_DEFAULT) {
    idx = texts.findIndex((t) =>
      /prefer not|decline|don'?t wish|do not wish|choose not|not to answer|rather not|not disclose/i.test(
        t,
      ),
    );
    if (idx >= 0) {
      console.log(`    picker "${label.slice(0, 30)}" declined — no option matches what is on file`);
    }
  }

  if (idx < 0) {
    // Say what was looked for as well as what was on offer. "No answer on
    // file" could mean the label was unreadable or the profile field is
    // simply blank, and those need opposite fixes.
    console.log(
      // The whole question when nothing was on file for it: thirty characters
      // of "as a ryder employee, would you" says a rule is missing and not
      // which one.
      `    picker "${label.slice(0, want ? 30 : 150)}" wanted ${JSON.stringify(want ?? null)}; offered ` +
        `${JSON.stringify(texts.filter(Boolean).slice(0, 8))}`,
    );
    await closePopups(page, form);
    // Hand the choices back so they reach the panel, where answering once
    // is the whole point.
    return { offered: texts.filter((t) => t && !/^select one$/i.test(t)) };
  }

  await options[idx].click({ timeout: 4000, force: true }).catch(() => {});
  await until(
    async () =>
      !/^select one$/i.test(((await btn.innerText()) || "").replace(/\s+/g, " ").trim()),
    1500,
  );
  const now = ((await btn.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
  console.log(`    picker "${label.slice(0, 30)}" -> "${texts[idx].slice(0, 30)}" (shows "${now.slice(0, 24)}")`);
  // Checked where it can be: the line chosen for what it means is the line
  // the form now shows.
  if (how?.byMeaning && norm(now).startsWith(norm(texts[idx]).slice(0, 40))) used("answer from the meaning of the list's lines, shown by the form as chosen");
  return !/^select one$/i.test(now);
}

/**
 * Fill a field, and count it only if it took.
 *
 * `fill(...).catch(() => {}); filled++` counted a field that threw as
 * filled, so "filled 20 fields" could describe a form with twenty empty
 * boxes. Four separate faults hid behind exactly this one line today.
 */
async function fillField(el, value, label) {
  const outcome = await el
    .fill(String(value), { timeout: 5000 })
    .then(() => true)
    .catch((e) => String(e?.message ?? e).split("\n")[0].slice(0, 70));
  if (outcome === true) return true;
  console.log(`    could not fill "${String(label).slice(0, 34)}": ${outcome}`);
  return false;
}

/**
 * Tick a consent box or a radio, and confirm it took.
 *
 * Three ways, because each fails on a different portal: check() is refused
 * on a control Playwright considers invisible, an ordinary click hangs on
 * "scrolling into view" on Workday, and where the native input is hidden
 * behind a styled sibling the thing a person actually clicks is the label.
 */
async function checkBox(el, label) {
  const ways = [
    () => el.check({ timeout: 3000 }),
    () => el.click({ timeout: 3000, force: true }),
    () =>
      el.evaluate((n) => {
        const lab =
          (n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null) ??
          n.closest("label") ??
          n.parentElement;
        if (!lab) throw new Error("nothing clickable around it");
        lab.click();
      }),
  ];

  let last = "not attempted";
  for (const attempt of ways) {
    last = await attempt()
      .then(() => true)
      .catch((e) => String(e?.message ?? e).split("\n")[0].slice(0, 70));
    if (last === true && (await el.isChecked().catch(() => true))) return true;
    if (last === true) last = "the click landed but the box stayed clear";
  }
  console.log(`    could not tick "${String(label).slice(0, 34)}": ${last}`);
  return false;
}

/**
 * Write the resume to disk and attach it, if this screen asks for a file.
 *
 * Every step here used to fail silently: a swallowed catch, and nothing in
 * the log either way. So a run that attached no resume at all looked
 * identical to one that did, and an ATS rejecting the submission for a
 * missing resume looked like no reason at all.
 */
// ---------------------------------------------------------------------------
// A cover letter, where a form asks for one
// ---------------------------------------------------------------------------

/** One letter per posting, written the first time a form asks and kept for the rest of it. */
const LETTERS = new Map();
async function coverLetterFor(job, profile) {
  if (LETTERS.has(job.id)) return LETTERS.get(job.id);
  const made = await writeCoverLetter({
    job,
    profile,
    resume: (profile.tailor_resumes === false ? null : job.tailored_resume) || profile.resume_text,
    apiKey: process.env.GEMINI_API_KEY,
  }).catch(() => null);
  // The same last look a resume gets: stock phrasing taken out, nothing put in.
  const text = made?.text ? tidyWriting(made.text).text : null;
  if (text) console.log(`    wrote a cover letter of ${text.split(/\s+/).length} words${made.by === "model" ? "" : " without the model"}`);
  LETTERS.set(job.id, text);
  return text;
}

/** What an upload box is for, from everything that names it: "cover", "resume", or neither said. */
async function uploadKind(el) {
  const said = await el
    .evaluate((n) => {
      const byFor = n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null;
      // What the box says of itself comes first. The words around it are
      // only gone by when it says nothing, and never from further out than
      // the part of the page that is this box's alone: a form with two
      // upload boxes mentions both a resume and a letter.
      const own = [n.id, n.name, n.getAttribute("aria-label"), n.getAttribute("data-automation-id"), n.getAttribute("data-testid"), byFor?.innerText].filter(Boolean).join(" | ");
      let around = "";
      for (let e = n.parentElement, d = 0; e && d < 4; d++, e = e.parentElement) {
        if (e.querySelectorAll("input[type=file]").length > 1) break;
        const t = (e.innerText || "").replace(/\s+/g, " ").trim();
        if (t && t.length < 220) around = t;
      }
      return { own, around };
    })
    .catch(() => ({ own: "", around: "" }));
  // A drop zone that reads a resume to fill the form in ("Autofill from
  // resume", Ashby's, above every one of its forms) is not the form's
  // resume box, though it names a resume: the resume put there left the
  // form's own Resume empty ("Missing entry for required field: Resume").
  const AUTOFILL = /auto-?fill|autocomplete (the )?(form|application)|parse (your|my|a) (resume|cv)|import (from )?(your |my )?(resume|cv)|pre-?fill/i;
  const kindOf = (t) => (isCoverLetter(t) ? "cover" : AUTOFILL.test(t) ? "autofill" : /resume|\bcv\b|curriculum/i.test(t) ? "resume" : null);
  return kindOf(said.own) ?? kindOf(said.around) ?? "unsaid";
}

/** The letter as a one-page PDF, in the applicant's name. */
async function buildLetterPdf(context, text, profile, jobId) {
  const name = (profile.full_name || "Applicant").trim();
  const safe = name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Applicant";
  const path = `/tmp/${safe}_Cover_Letter_${jobId}.pdf`;
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const reach = [profile.email, profile.phone].map((v) => String(v ?? "").trim()).filter(Boolean).join("  ·  ");
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><style>` +
    `body{font-family:Georgia,"Times New Roman",serif;font-size:11.5pt;line-height:1.5;color:#111;margin:0}` +
    `h1{font-size:15pt;margin:0 0 2pt}.reach{font-size:10pt;color:#444;margin:0 0 22pt}p{margin:0 0 11pt;white-space:pre-wrap}` +
    `</style></head><body><h1>${esc(name)}</h1><div class="reach">${esc(reach)}</div>` +
    String(text).split(/\n{2,}/).map((para) => `<p>${esc(para.trim())}</p>`).join("") +
    `</body></html>`;
  const sheet = await context.newPage();
  try {
    await sheet.setContent(html, { waitUntil: "load" });
    await sheet.pdf({ path, format: "Letter", margin: { top: "1in", bottom: "1in", left: "1in", right: "1in" } });
    return path;
  } catch {
    return null;
  } finally {
    await sheet.close().catch(() => {});
  }
}

/**
 * Put a cover letter where the screen has a place for one that is still
 * empty. Says nothing and does nothing on a screen that does not ask.
 */
async function attachCoverLetter(context, page, form, profile, job) {
  const inputs = await form.$$("input[type=file]").catch(() => []);
  let put = 0;
  for (const el of inputs) {
    if ((await uploadKind(el)) !== "cover") continue;
    if (await el.evaluate((n) => (n.files?.length ?? 0) > 0).catch(() => true)) continue;
    const text = await coverLetterFor(job, profile);
    const pdf = text ? await buildLetterPdf(context, text, profile, job.id) : null;
    if (!pdf) return put;
    if (await el.setInputFiles(pdf).then(() => true).catch(() => false)) {
      put++;
      await page.waitForTimeout(1500);
    }
  }
  if (put) console.log("    cover letter attached");
  return put;
}

/** The resume, then a cover letter where one is asked for. */
async function attachResume(context, page, form, profile, job) {
  const out = await attachResumeOnly(context, page, form, profile, job);
  await attachCoverLetter(context, page, form, profile, job).catch(() => 0);
  return out;
}

async function attachResumeOnly(context, page, form, profile, job) {
  let fileInputs = await form.$$("input[type=file]").catch(() => []);

  // Workday's upload lives on screen two and renders after the navigation
  // settles, so a look taken the instant the screen changed finds nothing
  // and the portal then refuses to advance with "Upload a file (5MB max)".
  // Only wait when this screen is asking for a file at all — a blind wait on
  // every step of every job is minutes of nothing.
  if (!fileInputs.length) {
    const asks = /resume|résumé|\bcv\b|upload|attach|drop files/i.test(
      (await form.evaluate(() => document.body?.innerText?.slice(0, 4000) ?? "").catch(() => "")) || "",
    );
    if (!asks) return { wanted: false, note: "no file input on this form" };
    // A file already on the screen is a file attached.
    const there = await form
      .evaluate(() => /successfully uploaded/i.test(document.body?.innerText ?? ""))
      .catch(() => false);
    // Said as "attached", so that it is remembered: Merck's second screen
    // showed the file kept from an earlier visit, nothing was noted, and the
    // third screen — questions that happen to mention a resume — was then
    // taken for a screen still waiting for one.
    if (there) return { wanted: true, note: "resume attached" };

    await form
      .waitForSelector("input[type=file]", { state: "attached", timeout: 8000 })
      .catch(() => null);
    fileInputs = await form.$$("input[type=file]").catch(() => []);

    // Some of these only create the input once the button is pressed.
    if (!fileInputs.length) {
      for (const b of (
        await form.$$('button, [role=button], [data-automation-id*="upload" i]').catch(() => [])
      ).slice(0, 25)) {
        const t = ((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
        if (!/select files?|upload|attach|choose file|add file/i.test(t)) continue;
        // Not the file that is already there. "…Resume_459.pdf Successfully
        // Uploaded!" contains the word upload, and pressing that chip — which
        // is also where its delete button lives — is how a finished upload
        // was prodded seven times on one form.
        if (/uploaded|successfully|\.(pdf|docx?)\b|delete|remove/i.test(t)) continue;
        if (!(await b.isVisible().catch(() => false))) continue;
        // The words of the button only when they are a button's words: this
        // log is public, and a file's name carries the applicant's.
        console.log(`    pressing "${/^[A-Za-z ]{3,24}$/.test(t) ? t : "an upload control"}" to bring out the file input`);
        await b.click({ force: true, timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(1500);
        fileInputs = await form.$$("input[type=file]").catch(() => []);
        if (fileInputs.length) break;
      }
    }

    // A resume that is ALREADY there is not a missing resume.
    //
    // The portal keeps what was uploaded on an earlier attempt, so the
    // second visit shows the filename and no input at all — and this
    // reported a required item still empty on a screen the portal itself
    // had just accepted.
    if (!fileInputs.length) {
      const shows = (
        (await form.evaluate(() => document.body?.innerText?.slice(0, 4000) ?? "").catch(() => "")) || ""
      );
      if (/successfully uploaded|\.pdf\b|\.docx?\b|remove file|delete file/i.test(shows)) {
        return { wanted: true, note: "resume attached" };
      }
      // The words "resume" or "upload" somewhere on a page are not a request
      // for a file. A question that reads "as shown on your resume" set this
      // off on a screen with nothing to upload to, and the application was
      // stopped for a missing file the screen had never asked for. A screen
      // is asking only when it shows something to upload with.
      const control = await form
        .evaluate(() => {
          const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          return Array.from(
            document.querySelectorAll('[data-automation-id*="upload" i], [data-automation-id*="attachment" i], [class*="dropzone" i], [class*="file-upload" i], [class*="fileupload" i], button, [role=button], label'),
          )
            .filter(shown)
            .some(
              (e) =>
                /upload|attachment/i.test(e.getAttribute("data-automation-id") || "") ||
                /dropzone|file-?upload/i.test(String(e.className || "")) ||
                /^(select files?|upload( a)?( file| resume| cv| document)?|choose( a)? file|browse( files?)?|attach( a)?( file| resume| cv| document)?|add( a)? (file|attachment)|drop files? here)\b/i.test((e.innerText || "").replace(/\s+/g, " ").trim()),
            );
        })
        .catch(() => true);
      if (!control) return { wanted: false, note: "the page mentions a resume but shows nothing to upload one with" };
      return { wanted: true, note: "this screen asks for a file but has no file input to set" };
    }
  }

  // Prefer the resume written for THIS job; fall back to the profile's own
  // text so a job that was never tailored still attaches something real.
  // The resume on file is text taken from an uploaded PDF, often with no
  // headings and no bullet marks; printed as it stands it is a column of
  // loose lines. When there is no resume written for this job it is put
  // into the standard layout first.
  // Someone who has asked for their own resume to be sent as it is gets
  // exactly that: the file they uploaded, untouched. Where it cannot be
  // fetched, their own text in the standard layout — still nothing rewritten.
  // The resume goes in the box for the resume: one that says so, or failing
  // that the first that is not the cover letter's. It used to go in the
  // first box whatever that box was for.
  if (fileInputs.length > 1) {
    const kinds = await Promise.all(fileInputs.map((el) => uploadKind(el)));
    const pick = kinds.indexOf("resume") >= 0 ? kinds.indexOf("resume") : kinds.findIndex((k) => k !== "cover" && k !== "autofill") >= 0 ? kinds.findIndex((k) => k !== "cover" && k !== "autofill") : kinds.findIndex((k) => k !== "cover");
    if (pick > 0) fileInputs = [fileInputs[pick], ...fileInputs.filter((_, i) => i !== pick)];
  } else if (fileInputs.length === 1 && (await uploadKind(fileInputs[0])) === "cover") {
    // The only box on this screen is for a letter; the resume is not put in it.
    return { wanted: false, note: "this screen asks for a cover letter only" };
  }
  const ownOnly = profile.tailor_resumes === false;
  if (ownOnly) {
    const own = await ownResumeFile(profile).catch(() => null);
    if (own) {
      const put = await fileInputs[0].setInputFiles(own).then(() => true).catch((e) => String(e?.message ?? e).slice(0, 80));
      if (put === true) {
        await page.waitForTimeout(3000);
        return { wanted: true, note: "resume attached" };
      }
    }
  }
  const resumeText = (ownOnly ? null : job.tailored_resume) || standardResume(profile.resume_text, profile);
  if (!resumeText) {
    return { wanted: true, note: "form wants a file but the profile has no resume text" };
  }
  if (ownOnly) {
    const plain = await (COST.pdfs++, buildResumePdf)(context, resumeText, profile, job.id);
    if (!plain) return { wanted: true, note: "resume PDF could not be built" };
    const put = await fileInputs[0].setInputFiles(plain).then(() => true).catch((e) => String(e?.message ?? e).slice(0, 80));
    if (put !== true) return { wanted: true, note: `attaching the resume failed: ${put}` };
    await page.waitForTimeout(3000);
    return { wanted: true, note: "resume attached" };
  }

  // Say what this resume looks like to a keyword screener, and close the
  // part of the gap that is honestly closable: the employer's own wording
  // for experience the resume already evidences. Nothing is added that the
  // candidate's own text does not prove, and what is missing is reported as
  // a gap rather than written in.
  const aligned = alignToPosting(resumeText, job.description ?? "", job.company ?? "", CONFIRMED_QUALS);
  if (aligned.after !== undefined) ATS_REPORT.set(job.id, { match: aligned.after, gaps: (aligned.gaps ?? []).slice(0, 12) });
  if (aligned.added?.length) used("resume put in the posting's own wording");
  if (aligned.added.length || aligned.before !== undefined) {
    console.log(
      `    ATS match ${aligned.before}% -> ${aligned.after}%` +
        (aligned.added.length ? `, their wording for: ${aligned.added.slice(0, 6).join(", ")}` : "") +
        (aligned.gaps.length ? ` | not evidenced: ${aligned.gaps.slice(0, 4).join(", ")}` : ""),
    );
  }

  // The last look before it is sent: the writing tidied by taking out
  // only, and every figure and credential in it held against the
  // candidate's own material. A document that claims something of its own
  // is not sent; the candidate's resume as they wrote it goes instead.
  let finalText = aligned.text || resumeText;
  const ownMaterial = [
    profile?.resume_text, ROLES, qualificationLines(CONFIRMED_QUALS),
    profile?.full_name, profile?.email, profile?.phone, profile?.address, profile?.city, profile?.state, profile?.postal_code, profile?.linkedin_url, profile?.website,
  ].filter(Boolean).join("\n");
  try {
    const tidy = tidyWriting(finalText);
    LAST_LOOK.resumes++;
    if (tidy.changes) { finalText = tidy.text; LAST_LOOK.tidied++; used("resume wording tidied"); }
    const claims = unsupportedClaims(finalText, ownMaterial);
    if (claims.length) {
      const own = standardResume(profile?.resume_text, profile) || String(profile?.resume_text ?? "");
      const again = alignToPosting(own, job.description ?? "", job.company ?? "", CONFIRMED_QUALS);
      const plain = tidyWriting(again.text || own).text;
      if (plain.trim() && !unsupportedClaims(plain, ownMaterial).length) {
        console.log(`    the resume written for this posting carried ${claims.length} thing(s) not in the candidate's own material; their own resume goes instead`);
        finalText = plain;
        LAST_LOOK.ownInstead++;
      }
    }
    // Measured on 120 real postings, the resume written for a posting named
    // fewer of its required qualifications than the person's own did on 15.
    // Writing one must never lose ground: where the person's own, arranged
    // for the posting, names more, that goes instead.
    if ((job.description ?? "").length > 300) {
      const own = standardResume(profile?.resume_text, profile) || String(profile?.resume_text ?? "");
      const plain = tidyWriting(alignToPosting(own, job.description ?? "", job.company ?? "", CONFIRMED_QUALS).text || own).text;
      // By the named skills, tools and credentials where the posting names
      // three or more; by every frequent term otherwise.
      const ra = requirementReport(finalText, job.description, job.company ?? "");
      const rb = requirementReport(plain, job.description, job.company ?? "");
      const byName = ra.named.total >= 3;
      const a = byName ? ra.named : ra.required;
      const b = byName ? rb.named : rb.required;
      if (plain.trim() && plain !== finalText && a.total && b.covered > a.covered && !unsupportedClaims(plain, ownMaterial).length) {
        console.log(`    the written resume named ${a.covered} of ${a.total} required qualifications and the candidate's own names ${b.covered}; their own goes instead`);
        finalText = plain;
        LAST_LOOK.ownCovers = (LAST_LOOK.ownCovers ?? 0) + 1;
      }
    }
  } catch (e) {
    console.log(`    the last look at the resume could not be taken: ${String(e?.message ?? e).slice(0, 80)}`);
    finalText = aligned.text || resumeText;
  }

  // A resume a recruiter cannot answer is no use however it reads. Where
  // the text carries neither the email nor the phone number on file — a
  // resume pasted without its header, or one whose header was an image —
  // the two are put under the name, from the profile.
  try {
    const flat = finalText.toLowerCase();
    const hasMail = profile?.email && flat.includes(String(profile.email).toLowerCase());
    const tail = String(profile?.phone ?? "").replace(/\D/g, "").slice(-10);
    const hasPhone = tail.length === 10 && finalText.replace(/\D/g, "").includes(tail);
    const missing = [!hasMail && profile?.email, !hasPhone && tail.length === 10 && profile?.phone].filter(Boolean);
    if (missing.length) {
      const lines = finalText.split("\n");
      const at = Math.max(0, lines.findIndex((l) => l.trim())) + 1;
      lines.splice(at, 0, missing.join(" | "));
      finalText = lines.join("\n");
      LAST_LOOK.contactAdded++;
      console.log(`    the resume's text had no ${[!hasMail && "email", !hasPhone && tail.length === 10 && "phone number"].filter(Boolean).join(" or ")} on it; put under the name from the profile`);
    }
  } catch { /* as it was */ }

  let pdf = await (COST.pdfs++, buildResumePdf)(context, finalText, profile, job.id);
  if (!pdf) return { wanted: true, note: "resume PDF could not be built" };
  // The printed file read back on its own (resumeverify.mjs) and held
  // against the person's master record: a claim the record does not hold,
  // or text a screener would not get back whole, is repaired or replaced by
  // the strongest version that passes. Never holds the application back.
  try {
    const record = buildRecord(profile, ROLE_ROWS, CONFIRMED_QUALS);
    const own = withContact(standardResume(profile?.resume_text, profile) || String(profile?.resume_text ?? ""), profile);
    const out = await verifiedResume({
      text: finalText, pdf, record, job, profile, ownText: own,
      build: (t, n) => (COST.pdfs++, buildResumePdf)(context, t, profile, `${job.id}-v${n}`),
      printed: (file) => PRINTED.get(file) ?? null,
    });
    RESUME_CHECK[out.verification?.checked ? (out.verification.ok ? "passed" : "failed") : "unchecked"]++;
    if (out.outcome === "repaired") RESUME_CHECK.repaired++;
    if (/^own/.test(out.outcome)) RESUME_CHECK.own++;
    if (out.pdf !== pdf) { fs.copyFileSync(out.pdf, pdf); finalText = out.text; }
    const v = out.verification ?? {};
    console.log(`    resume read back (${v.extraction?.reader ?? "no reader"}): ${v.checked ? (v.ok ? "passes" : `${v.claims.length} claim(s), ${v.problems.length} problem(s)`) : "not checked"}; sent: ${out.outcome}${out.repairs ? `, ${out.repairs} repair(s)` : ""}`);
    RESUME_RECORDS.set(job.id, resumeRecordOf({ text: finalText, outcome: out.outcome, verification: v, job, profile, record }));
  } catch (e) {
    console.log(`    the resume read-back could not be taken: ${String(e?.message ?? e).slice(0, 60)}`);
  }
  try {
    const check = documentCheck({ text: finalText, source: ownMaterial, posting: job.description ?? "", company: job.company ?? "", pdfPath: pdf, profile });
    console.log(`    ${check.line}`);
    if (check.requirements?.required?.total) {
      const had = ATS_REPORT.get(job.id) ?? { match: aligned.after, gaps: [] };
      // What is kept on the job: the share of the posting's named skills,
      // tools and credentials the resume shows, and which it does not —
      // where the posting names at least three. Otherwise the wider reading.
      const nm = check.requirements.named;
      const useNamed = nm && nm.total >= 3;
      ATS_REPORT.set(job.id, { ...had, match: (useNamed ? nm.percent : check.requirements.required.percent) ?? had.match, gaps: [...new Set([...(nm?.missing ?? []), ...(useNamed ? [] : check.requirements.required.missing), ...(useNamed ? [] : (had.gaps ?? []))])].slice(0, 12) });
    }
    if (check.pdf.checked) {
      LAST_LOOK.pdfRead++;
      if (!check.pdf.ok) {
        LAST_LOOK.pdfBad++;
        // Why, in the reader's own terms; none of them holds any of the text.
        console.log(`note: the resume PDF did not read back cleanly: ${check.pdf.problems.join("; ")}`);
      }
    }
    if (check.requirements?.required?.total) LAST_LOOK.required.push(check.requirements.required.percent ?? 0);
    if (check.requirements?.named?.total >= 3) (LAST_LOOK.named ??= []).push(check.requirements.named.percent ?? 0);
    if (check.pdf.checked && !check.pdf.ok) console.log(`    the PDF does not read back cleanly: ${check.pdf.problems.join("; ")}`);
  } catch { /* a report, not a gate */ }

  const outcome = await fileInputs[0]
    .setInputFiles(pdf)
    .then(() => true)
    .catch((e) => String(e?.message ?? e).slice(0, 80));
  if (outcome !== true) return { wanted: true, note: `attaching the resume failed: ${outcome}` };

  await page.waitForTimeout(3000); // ATS parse the upload
  // Whether the form is in fact holding a file. Where the box itself can
  // say — some forms take the file and clear the box — an empty one after
  // a quiet failure is put right once and then said.
  const holding = async () => fileInputs[0].evaluate((n) => (n.isConnected ? n.files?.length ?? null : null)).catch(() => null);
  let held = await holding();
  if (held === 0) {
    const named = await page.evaluate((name) => (document.body?.innerText ?? "").includes(name), nodePath.basename(pdf)).catch(() => false);
    if (!named) {
      await fileInputs[0].setInputFiles(pdf).catch(() => {});
      await page.waitForTimeout(2500);
      held = await holding();
      const namedNow = await page.evaluate((name) => (document.body?.innerText ?? "").includes(name), nodePath.basename(pdf)).catch(() => false);
      if (held === 0 && !namedNow) console.log("    the form shows no resume held after two tries; it may have taken it without saying");
    }
  }
  return { wanted: true, note: "resume attached" };
}

// Aggregators list jobs and link out; they never host the form. A run
// against remoteok.com found 51 inputs on the page — all of them its own
// search and filter widgets — and zero to fill.
const AGGREGATOR_RE =
  /(^|\.)(remoteok\.com|arbeitnow\.com|remotive\.(com|io)|weworkremotely\.com|indeed\.com|ziprecruiter\.com|glassdoor\.com|linkedin\.com|simplyhired\.com|monster\.com|dice\.com|jooble\.org|adzuna\.)/i;

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * ADP's own sign-in or registration page, met anywhere: what it asks for is
 * written to the log by shape (pageshape.mjs: its steps, box labels and
 * kinds, buttons and links, the address without the query's values; never
 * a value), and the posting is set out for the person. Nothing is typed
 * and nothing is pressed. Null where the page is not ADP's.
 */
async function adpSignInWall(page) {
  if (!isAdpHost(hostOf(page.url()))) return null;
  await logAdpShape(page, "ADP sign-in or registration page");
  return { status: "needs_help", help_reason: "login", note: ADP_SIGNIN_NOTE };
}

/** ADP's page as it stands, by shape only, frame by frame. */
async function logAdpShape(page, what) {
  let said = 0;
  for (const f of page.frames()) {
    if (f !== page.mainFrame() && !isAdpHost(hostOf(f.url()))) continue;
    const raw = await f.evaluate(readShape).catch(() => null);
    if (!raw) continue;
    const snap = safeShape(raw, f.url());
    if (!snap.counts.fields && !snap.buttons.length && !snap.links.length) continue;
    console.log(`    ${what}, by shape: ${JSON.stringify(snap).slice(0, 1500)}`);
    said++;
  }
  if (!said) console.log(`    ${what}, by shape: nothing readable on it`);
  return said;
}

/**
 * Follow a link that leaves this page for the employer's real application.
 *
 * Worth doing whenever there is no form here, not just on known aggregators:
 * plenty of company job pages are a description with an "Apply" link to the
 * ATS on another host.
 */
async function followExternalApply(page) {
  const here = hostOf(page.url());
  // Not just <a>. An aggregator's "Apply for this job" is often a button that
  // navigates with JavaScript, and a link-only search walked straight past a
  // control sitting in the middle of the page.
  const candidates = await page
    .$$('a[href], button, [role=button], input[type=button]')
    .catch(() => []);

  for (const link of candidates) {
    const href =
      (await link.getAttribute("href").catch(() => null)) ??
      (await link.getAttribute("data-href").catch(() => null));
    const text = ((await link.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();

    // A control with no href can only be judged by its words, and only a
    // clear apply label is worth a click — clicking the wrong thing navigates
    // away from the posting entirely.
    if (!href) {
      if (!APPLY_RE.test(plainWords(text))) continue;
      if (!(await link.isVisible().catch(() => false))) continue;
      const popupPromise = page.waitForEvent("popup", { timeout: 8000 }).catch(() => null);
      await link.click({ timeout: 8000 }).catch(() => {});
      const popup = await popupPromise;
      if (popup) {
        await popup.waitForLoadState("domcontentloaded").catch(() => {});
        return popup;
      }
      await page.waitForLoadState("domcontentloaded").catch(() => {});
      if (hostOf(page.url()) !== here) return page;
      continue;
    }

    let target;
    try {
      target = new URL(href, page.url());
    } catch {
      continue;
    }
    if (!/^https?:$/.test(target.protocol)) continue;
    if (target.hostname === here) continue;

    const looksLikeApply =
      APPLY_RE.test(plainWords(text)) ||
      /\bapply\b/i.test(text) ||
      /(greenhouse|lever\.co|ashbyhq|myworkdayjobs|smartrecruiters|workable|icims|taleo)/i.test(
        target.hostname,
      );
    if (!looksLikeApply) continue;

    // Some of these open a new tab; most navigate in place.
    const popupPromise = page.waitForEvent("popup", { timeout: 8000 }).catch(() => null);
    await link.click({ timeout: 8000 }).catch(() => {});
    const popup = await popupPromise;

    if (popup) {
      await popup.waitForLoadState("domcontentloaded").catch(() => {});
      return popup;
    }
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    if (hostOf(page.url()) !== here) return page;
  }
  return null;
}

// Step one of getting to a form: the control that says "apply".
// "Continue Application" is what Workday shows in place of Apply once one
// has been started — and three Booz Allen postings came back "no fields at
// all" on five consecutive runs because of it. The half-finished application
// was sitting right there behind a button nobody was looking for.
const APPLY_RE =
  /^(apply|apply now|apply for this job|apply to this job|apply here|start application|start your application|continue application|continue my application|resume application|submit application|i'?m interested|apply online)$/i;

/**
 * A button's words without its decoration. "APPLY »", "Apply now ›" and
 * "→ Apply" are all "apply"; anchored patterns saw none of them, and a
 * SuccessFactors posting sat there with its Apply button unpressed.
 */
const plainWords = (t) => String(t ?? "").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "").replace(/\s+/g, " ").trim();

// Step two, which only Workday insists on, and which this missed entirely.
//
// Clicking Apply on a Workday posting does not open a form. It offers a
// choice — "Autofill with Resume" or "Apply Manually" — and neither of those
// matches APPLY_RE, so the applier clicked Apply, found no fields, and
// reported "no submit button" while looking at a menu. That is every one of
// the 25 Workday attempts in the last run.
//
// Manual is preferred over autofill: autofill uploads a resume and waits for
// Workday to parse it into fields, which is slower, and leaves the fields it
// guessed wrong in place.
const APPLY_STEP_RE =
  /^(apply manually|manual|start manually|autofill with resume|apply with resume|use my last application|create account|next|continue)$/i;

/** Workday's choice screen, in the order worth trying. */
const STEP_PRIORITY = ["apply manually", "manual", "start manually", "use my last application"];

/**
 * Bring the application form on screen, and return the frame holding it.
 *
 * Clicks an Apply control only when there is nothing to fill yet, so a page
 * that already shows its form is never disturbed.
 */
/**
 * Get the cookie banner out of the way.
 *
 * It is an overlay, and an overlay eats clicks. That is the whole shape of
 * the AT&T failure: every click "succeeded" — Playwright hit the banner —
 * and the page never changed, so sign-in, registration and the panel switch
 * all reported success while doing nothing at all.
 *
 * Accept rather than decline. This is a portal the user is choosing to apply
 * to, acceptance is what keeps a login session working, and a declined
 * banner on some Workday tenants simply reappears on the next page.
 */
async function dismissBanners(page) {
  const WORDS =
    /^(accept( all)?( cookies)?|allow all( cookies)?|i accept|agree|i agree|ok|got it|continue|consent (&|and) continue|accept (&|and) (continue|close))$/i;
  for (const frame of framesOf(page)) {
    // ADP draws its buttons as its own element, <sdf-button>; its consent
    // banner sat over the Apply button through four presses. Looked for on
    // their own and first: on a careers page they come after more links
    // than the search below reads through.
    const pressedOwn = await frame
      .evaluate((src) => {
        const words = new RegExp(src, "i");
        for (const n of document.querySelectorAll("sdf-button")) {
          const t = (n.innerText || n.getAttribute("aria-label") || n.shadowRoot?.textContent || n.textContent || "").replace(/\s+/g, " ").trim();
          if (!words.test(t)) continue;
          // Not the form's own button (outbound.mjs bannerMayPress).
          const form = n.closest("form");
          if (form && [...form.elements].some((e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/^(hidden|submit|button|image|reset)$/i.test(e.type || ""))) continue;
          const r = n.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0)) continue;
          (n.shadowRoot?.querySelector("button") ?? n).click();
          return t.slice(0, 24);
        }
        return null;
      }, WORDS.source)
      .catch(() => null);
    if (pressedOwn) {
      console.log(`    dismissed a banner: "${pressedOwn}"`);
      await page.waitForTimeout(800);
    }
    for (const el of (await frame.$$("button, a, [role=button], sdf-button").catch(() => [])).slice(0, 80)) {
      try {
        // A button drawn as its own element keeps its words where innerText
        // does not look: in its label, or inside its own shadow.
        const t = (
          (await el.innerText().catch(() => "")) ||
          (await el.getAttribute("aria-label").catch(() => "")) ||
          (await el.evaluate((n) => n.shadowRoot?.textContent || n.textContent || "").catch(() => "")) ||
          ""
        ).replace(/\s+/g, " ").trim();
        if (!WORDS.test(t)) continue;
        if (!(await el.isVisible().catch(() => false))) continue;
        // Never a control that could send the form, never a link off the
        // posting's sites, and a bare "Continue" or "OK" only on something
        // drawn over the page or about cookies (outbound.mjs).
        if (!bannerMayPress(await el.evaluate(bannerFacts).catch(() => ({ sendsForm: true })), pageChain(page))) continue;
        // Forced, like every other click on these portals. An ordinary one
        // hangs on "scrolling into view" and the catch swallowed it, so six
        // applications reported a page with no fields on it while a cookie
        // banner sat over the sign-in form saying "Accept Cookies".
        const own = await el.evaluate((n) => n.tagName.toLowerCase() === "sdf-button").catch(() => false);
        const landed = own
          ? await el.evaluate((n) => { (n.shadowRoot?.querySelector("button") ?? n).click(); return true; }).catch(() => false)
          : await el
              .click({ timeout: 3000, force: true })
              .then(() => true)
              .catch(() => false);
        if (landed) {
          console.log(`    dismissed a banner: "${t.slice(0, 24)}"`);
          await page.waitForTimeout(600);
        }
      } catch {
        /* a banner that will not close must not end the application */
      }
    }
  }
}

/**
 * Whether the boxes in a frame are an application's.
 *
 * Counting boxes cannot tell a form from a page: a careers site's posting
 * page has a search bar, filters and a newsletter signup, and that is more
 * boxes than some real applications have. What an application has that a
 * page does not is a request for the applicant: a name, an email address, a
 * phone number, a resume, or a password to sign in with. Two of those, or a
 * file box or a password box on its own, and it is one. An email box by
 * itself is a mailing list.
 */
async function applicationLike(frame) {
  return await frame
    .evaluate(() => {
      const shown = (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const boxes = Array.from(document.querySelectorAll("input, textarea, select")).filter((e) => e.type !== "hidden");
      if (boxes.some((e) => e.type === "password" && shown(e))) return true;
      // A file box is usually hidden behind a styled button; its presence is enough.
      if (boxes.some((e) => e.type === "file")) return true;
      const about = (e) =>
        [
          e.getAttribute("name"),
          e.id,
          e.getAttribute("autocomplete"),
          e.getAttribute("aria-label"),
          e.getAttribute("placeholder"),
          e.labels?.[0]?.innerText,
          e.getAttribute("data-automation-id"),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
      const signals = new Set();
      for (const e of boxes) {
        if (!shown(e)) continue;
        const a = about(e);
        if (/first.?name|given.?name|last.?name|family.?name|surname|full.?name|legal.?name|\byour name\b|(^|[^a-z])name([^a-z]|$)/.test(a) && !/user.?name|company|search|keyword/.test(a)) signals.add("name");
        // An email box alone is a signup; beside a name or a phone it is a form.
        if (e.type === "email" || /e-?mail/.test(a)) signals.add("email");
        if (/phone|mobile|\btel\b/.test(a)) signals.add("phone");
        if (/resume|\bcv\b|cover.?letter|linkedin/.test(a)) signals.add("resume");
        if (/address.?line|street|postal|zip.?code|\bcity\b/.test(a)) signals.add("address");
      }
      return signals.size >= 2;
    })
    .catch(() => true); // unreadable: behave as before
}

async function revealForm(page) {
  // Before anything is clicked, because everything after this depends on
  // clicks actually reaching what they are aimed at.
  await dismissBanners(page).catch(() => {});

  // `page` may be reassigned below if the application lives on another tab.
  // Give a client-rendered form a chance to appear before concluding anything.
  await page
    .waitForSelector("input:not([type=hidden]), textarea, select", { timeout: 12000 })
    .catch(() => {});

  let found = await richestFrame(page);
  if (found.count >= 3) {
    if (await applicationLike(found.frame)) {
      // Taken for the form before anything was pressed, with an Apply
      // control on show: what the page is made of, by shape, so the next
      // look at such a stop is not blind (two Oracle postings on 28 Nov
      // were left on their own page, APPLY NOW unpressed, for a reason the
      // logs do not show). Tags, types, counts and short button words only.
      const shape = await found.frame
        .evaluate((src) => {
          const re = new RegExp(src, "i");
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const words = (e) => (e.innerText || e.getAttribute("aria-label") || e.value || "").replace(/\s+/g, " ").trim().replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
          // A way in, not the form's own button: an "Apply" that submits a
          // form is where an application ends, not where it starts.
          const apply = Array.from(document.querySelectorAll("a, button, [role=button]")).filter((b) => vis(b) && re.test(words(b)) && !(b.type === "submit" && b.closest("form")));
          if (!apply.length) return null;
          const boxes = Array.from(document.querySelectorAll("input, textarea, select")).filter((e) => e.type !== "hidden");
          const kinds = {};
          for (const e of boxes.filter(vis)) {
            const k = `${e.tagName.toLowerCase()}:${e.type || ""}${e.closest("[role=dialog], dialog") ? "@dialog" : ""}`;
            kinds[k] = (kinds[k] ?? 0) + 1;
          }
          return {
            path: location.pathname.split("/").filter(Boolean).slice(-3).map((x) => (/^(jobs?|apply|careers?|application|candidate|posting|job-details?|en|us|en-us|sites|requisitions|preview|search|email)$/i.test(x) ? x.toLowerCase() : /^\d+$/.test(x) ? "[id]" : "#")).join("/"),
            shownBoxes: kinds,
            files: boxes.filter((e) => e.type === "file").length,
            filesShown: boxes.filter((e) => e.type === "file" && vis(e)).length,
            passwords: boxes.filter((e) => e.type === "password" && vis(e)).length,
            apply: apply.slice(0, 3).map((b) => `${b.tagName.toLowerCase()}:${words(b).slice(0, 30)}`),
            dialogs: Array.from(document.querySelectorAll("[role=dialog], dialog")).filter(vis).length,
            frames: document.querySelectorAll("iframe").length,
          };
        }, APPLY_RE.source)
        .catch(() => null);
      if (shape) console.log(`    taken for the application before anything was pressed, an Apply control on show: ${JSON.stringify(shape)}`);
      return { frame: found.frame, page };
    }
    // Boxes, but not an application's. DuPont's posting page has a search
    // bar, a language picker and a "send me job alerts" signup — more than
    // three boxes — and the applier sat down and filled in the signup. An
    // application asks who you are. Where nothing on the page does, the
    // page is the posting, and its Apply button is the way in.
    console.log("    the boxes on this page are not an application's (no name, phone, resume or password among them); looking for the way to apply");
    const moved = await followExternalApply(page);
    if (moved) {
      await moved
        .waitForSelector("input:not([type=hidden]), textarea, select", { timeout: 12000 })
        .catch(() => {});
      const there = await richestFrame(moved);
      if (there.count >= 3 && (await applicationLike(there.frame))) return { frame: there.frame, page: moved };
      page = moved;
      found = there;
    }
  }

  // An aggregator never hosts the form, so go looking for the real one
  // before clicking anything here.
  if (AGGREGATOR_RE.test(hostOf(page.url()))) {
    const moved = await followExternalApply(page);
    if (moved) {
      await moved
        .waitForSelector("input:not([type=hidden]), textarea, select", { timeout: 12000 })
        .catch(() => {});
      const there = await richestFrame(moved);
      if (there.count >= 3) return { frame: there.frame, page: moved };
      page = moved;
      found = there;
    }
  }

  // Four passes, not two. Workday needs three clicks before a field exists —
  // Apply, then the manual-or-autofill choice, then past a sign-in wall — and
  // two attempts could never get there however good the selectors were.
  const seenControls = [];
  // Each press and what came of it, by shape: printed only where no form
  // was reached. A careers site's postings ended four times on 28 Nov as
  // "pressed Apply Now", a cookie banner answered after it, and then a page
  // with nothing to fill and Apply Now still on it, with nothing to say
  // whether the press had moved the page, opened a tab, or been lost.
  const trail = [];
  const whereNow = (from) => {
    try {
      const a = new URL(page.url());
      const b = new URL(from);
      return a.host !== b.host ? "another host" : a.pathname !== b.pathname ? "another path" : a.search !== b.search || a.hash !== b.hash ? "same path, new query" : "same address";
    } catch {
      return "?";
    }
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    let clicked = false;
    // What the press was: where its link pointed, the address it was made
    // from, and whether a tab came of it. Read after the press below.
    let pressedHref = "";
    let pressedFrom = "";
    let pressedTab = null;
    const onPage = [];
    // A banner that arrives late sits over the button about to be pressed;
    // it is looked for before every press, not once at the door.
    await dismissBanners(page).catch(() => {});

    // iCIMS's email step is the application's first step, filled and sent
    // by its own door (icimsDoor): its "Next" is never pressed from here
    // with the email box empty. Four such presses set off the step's own
    // invisible check before an email was ever typed (selftest: icims).
    {
      let door = false;
      for (const f of framesOf(page)) {
        const b = await f.$('input[name="css_loginName"], input[id*="loginName" i]').catch(() => null);
        if (b && (await b.isVisible().catch(() => false))) { door = true; break; }
      }
      if (door) { trail.push({ attempt, icimsDoor: true, nothingToPress: true }); break; }
    }

    for (const frame of framesOf(page)) {
      const controls = await frame.$$("a, button, input[type=submit], [role=button]").catch(() => []);
      const matches = [];

      for (const control of controls) {
        const text = (
          (await control.innerText().catch(() => "")) ||
          (await control.getAttribute("value").catch(() => "")) ||
          (await control.getAttribute("aria-label").catch(() => "")) ||
          ""
        )
          .replace(/\s+/g, " ")
          .trim();
        if (!text) continue;
        if (!(await control.isVisible().catch(() => false))) continue;
        if (onPage.length < 14) onPage.push(text.slice(0, 40));
        const words = plainWords(text);
        if (APPLY_RE.test(words) || APPLY_STEP_RE.test(words)) matches.push({ control, text: words });
      }

      if (!matches.length) continue;

      // Prefer the manual route when Workday offers the choice; otherwise take
      // whatever matched first.
      matches.sort((a, b) => {
        const rank = (t) => {
          const i = STEP_PRIORITY.indexOf(t.toLowerCase());
          return i === -1 ? STEP_PRIORITY.length : i;
        };
        return rank(a.text) - rank(b.text);
      });

      const pick = matches[0];
      // Said, because "it pressed something and ended up somewhere else" is
      // not a thing a log should leave to be guessed at.
      console.log(`    pressed "${pick.text.slice(0, 30)}" to reach the application`);
      // Where the button leads, if it is a link, and any new tab it opens:
      // a careers site's "Apply Now" often opens the application in a tab
      // of its own, and four presses on the first tab found nothing.
      const href = await pick.control
        .evaluate((n) => { const a = n.closest("a[href]"); try { return a ? new URL(a.getAttribute("href"), location.href).href : ""; } catch { return ""; } })
        .catch(() => "");
      const before = page.url();
      const tabsBefore = new Set(page.context().pages());
      let [tab] = await Promise.all([
        page.context().waitForEvent("page", { timeout: 5000 }).catch(() => null),
        // Where something lies over the button and the press cannot land,
        // the button is pressed by the page itself.
        pick.control.click({ timeout: 5000 }).catch(() => pick.control.evaluate((n) => n.click()).catch(() => {})),
      ]);
      // A tab that opens after the wait for one has ended. A board's chat
      // bubble lay over its Apply link (28 Nov): the press could not land,
      // the page pressed it itself five seconds on, and the employer's form
      // opened in a new tab no one was waiting for any more, while the
      // board's own search boxes were taken for the application.
      for (let i = 0; !tab && i < 8; i++) {
        tab = page.context().pages().find((p) => !tabsBefore.has(p) && !p.isClosed()) ?? null;
        if (!tab) await page.waitForTimeout(500);
      }
      pressedHref = /^https?:/i.test(href) ? href : "";
      pressedFrom = before;
      pressedTab = tab;
      if (tab) {
        await tab.waitForLoadState("domcontentloaded", { timeout: 20000 }).catch(() => {});
        console.log("    that opened the application in a new tab; carrying on there");
        page = tab;
      } else if (attempt >= 1 && /^https?:/i.test(href) && page.url() === before && href.split("#")[0] !== before.split("#")[0]) {
        // Pressed twice and nothing moved: go where the link points.
        console.log("    the press did not move the page; going to the link's own address");
        await page.goto(href, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
      }
      clicked = true;
      break;
    }

    // Kept so a run that still fails says what it was looking at, rather than
    // only that it found nothing. Guessing at a DOM that cannot be opened
    // from here is what made this take three attempts to find.
    if (onPage.length && seenControls.length === 0) seenControls.push(...onPage);

    if (!clicked) {
      if (attempt > 0) {
        trail.push({
          attempt,
          nothingToPress: true,
          shownControls: onPage.length,
          loading: await page.evaluate(() => document.readyState).catch(() => "unreadable"),
        });
      }
      break;
    }

    // The click may navigate, open the form in place, or reveal an iframe.
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    await page
      .waitForSelector("input:not([type=hidden]), textarea, select", { timeout: 12000 })
      .catch(() => {});

    found = await richestFrame(page);
    trail.push({
      attempt,
      tab: Boolean(pressedTab),
      landed: pressedTab ? "a new tab" : whereNow(pressedFrom),
      link: pressedHref ? (pressedHref.split("#")[0] === pressedFrom.split("#")[0] ? "to this page" : "elsewhere") : "none",
      boxes: found.count,
      tabsOpen: page.context().pages().length,
    });
    if (found.count >= 3) {
      // The press left the page exactly as it was — no new tab, the same
      // address — and its boxes are still not an application's: the press
      // did not land. Where it was a link to somewhere else, that is where
      // a person would end up, so go there rather than fill the page's own
      // search boxes and report that it has no submit button.
      const stayed = !pressedTab && page.url() === pressedFrom;
      if (stayed && pressedHref && pressedHref.split("#")[0] !== pressedFrom.split("#")[0] && !(await applicationLike(found.frame))) {
        console.log("    the press left the page as it was and its boxes are not an application's; going to the link's own address");
        await page.goto(pressedHref, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
        await page
          .waitForSelector("input:not([type=hidden]), textarea, select", { timeout: 12000 })
          .catch(() => {});
        found = await richestFrame(page);
        if (found.count >= 3) return { frame: found.frame, page };
        continue;
      }
      return { frame: found.frame, page };
    }
  }

  // Still nothing. A description page that links out to the ATS is common
  // even off the aggregators, so try that before giving up.
  if (found.count < 3) {
    const moved = await followExternalApply(page);
    if (moved) {
      await moved
        .waitForSelector("input:not([type=hidden]), textarea, select", { timeout: 12000 })
        .catch(() => {});
      const there = await richestFrame(moved);
      if (there.count > found.count) return { frame: there.frame, page: moved };
    }
  }

  if (found.count < 3 && seenControls.length) {
    console.log(`    no form; buttons on page: ${JSON.stringify(seenControls)}`);
  }
  if (found.count < 3 && trail.length) console.log(`    no form after ${trail.filter((t) => !t.nothingToPress).length} press(es); what each did: ${JSON.stringify(trail)}`);

  return { frame: found.frame, page };
}

// ---------------------------------------------------------------------------
// Apply to one job
// ---------------------------------------------------------------------------
let GREENHOUSE_BOARDS = null;
/** The employer's Greenhouse board name, from the companies list or its name. */
async function greenhouseBoard(company) {
  const key = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (!GREENHOUSE_BOARDS) {
    const rows = (await db("companies?ats=eq.greenhouse&select=name,token&limit=1000").catch(() => null)) ?? [];
    GREENHOUSE_BOARDS = new Map(rows.filter((r) => r?.token).map((r) => [key(r.name), String(r.token)]));
  }
  return GREENHOUSE_BOARDS.get(key(company)) ?? (key(company) || null);
}

/**
 * Apply, and where the employer's own page shows no form, apply through the
 * form Greenhouse hosts for the same job.
 *
 * Carvana's postings point at carvana.com/careers/apply?gh_jid=8360004, a page
 * of Carvana's own that sits behind a Cloudflare check and showed this
 * runner nothing but that check — seven jobs in one run. The application
 * itself is a Greenhouse form, and Greenhouse serves the same form for the
 * same job at its own address; the employer's page only embeds it. So when
 * the wrapper yields nothing, go to what it wraps.
 */
// ADP and UKG each know the applicant by one email across every employer,
// and two sign-ins under it at once undo each other: ADP answered one of two
// workers "another user account already exists" and the other with its code
// box. Their postings are taken one at a time.
// What a list was asked for, as the log may show it: a plain yes, no or
// number as it is, anything else — a name, an employer, a town — by its
// length only. The log is public.
function shownWant(want) {
  const w = String(want ?? "").trim();
  return /^(yes|no|n\/a|none|other|not listed|\d{1,4}|(i )?(do not|don't|decline|prefer not)\b.{0,40})$/i.test(w) ? `"${w.slice(0, 24)}"` : `a ${w.length}-letter answer`;
}
const TICK_SAID = new Set();
const ONE_AT_A_TIME = { adp: null, ukg: null };
// What left the browser after a press, per posting in hand (leftafter.mjs):
// requests by kind and class of host only, never an address or a body.
const LEAVING = new Map();
async function applyToJob(context, job, profile, answers) {
  // The window held to the posting's own sites before any of its pages
  // loads (outbound.mjs): nothing of the person to another site, no typing
  // into another site's frame, no press of a form that would leave them. A
  // window that cannot be held is not used: the error parks the posting.
  // Where this application's minutes go (phases.mjs): counted, nothing changed.
  phaseStart(job?.id, job?.ats);
  const guard = await protectContext(context, { count: used, gated: (id) => SUBMIT.pressedAt.has(id) || SUBMIT.abandoned.has(id) });
  // The chain of the address that will be opened: a job board's posting
  // goes to the employer's own address it carries (boardGate), never the board.
  guard.begin(boardGate(job).job ?? job, profile, answers);
  try {
    const out = outboundOutcome(job, await applyToJobSettled(context, job, profile, answers), submitPressed(job));
    phaseEnd(job?.id, out?.status);
    return out;
  } finally {
    phaseEnd(job?.id, "threw");
    guard.end(job);
    outboundForget(job);
  }
}
async function applyToJobSettled(context, job, profile, answers) {
  // Whatever ends an application after its final Submit was pressed — a
  // page that closed, a navigation that failed, a crash — it is filed as
  // sent and unconfirmed, never as an error to be tried again
  // (submitgate.mjs settleAfterPress). Before the press, as it ended.
  const leaving = job?.id ? watchLeaving(context) : null;
  if (leaving) LEAVING.set(job.id, leaving);
  try {
    return settleAfterPress(await applyToJobLane(context, job, profile, answers), submitPressed(job));
  } catch (e) {
    if (!submitPressed(job)) throw e;
    return settleAfterPress({ status: "needs_help", help_reason: "error", note: String(e?.message ?? e).split("\n")[0].slice(0, 200) }, true);
  } finally {
    leaving?.stop();
    if (leaving && LEAVING.get(job.id) === leaving) LEAVING.delete(job.id);
  }
}
async function applyToJobLane(context, job, profile, answers) {
  const lane = job.ats === "adp" || job.ats === "ukg" ? job.ats : null;
  if (!lane) return await applyToJobFree(context, job, profile, answers);
  for (let i = 0; ONE_AT_A_TIME[lane] && i < 400; i++) await new Promise((r) => setTimeout(r, 1500));
  ONE_AT_A_TIME[lane] = job.id;
  try {
    return await applyToJobFree(context, job, profile, answers);
  } finally {
    if (ONE_AT_A_TIME[lane] === job.id) ONE_AT_A_TIME[lane] = null;
  }
}
/**
 * Counted, and nothing changed: on a posting at an employer's own site,
 * whether the page the engine's own filler worked on left the posting's own
 * sites, and whether a request with a body went to a host off them (the
 * fall-back reader's chain: the posting's own domains and the known hiring
 * systems). Since 30 Nov the window itself is held (outbound.mjs): this
 * still says how often a page tried, and by kind whether what it sent
 * carried the person's data and what became of it. Counts only
 * (agenttrial.mjs reads them).
 */
function watchOwnSite(context, job) {
  if (trialScope(job) !== "own") return () => {};
  const chain = chainOf(job);
  const met = { left: 0, posted: 0 };
  const on = (req) => {
    try {
      const u = req.url();
      if (!/^https?:/i.test(u) || allowedUrl(u, chain)) return;
      if (req.isNavigationRequest()) { if (!req.frame().parentFrame()) met.left++; } else if (!/^(GET|HEAD|OPTIONS)$/i.test(req.method())) met.posted++;
    } catch { /* a count is never a reason to stop */ }
  };
  context.on("request", on);
  return () => {
    context.off("request", on);
    used(OBSERVED.own);
    if (met.left) used(OBSERVED.left);
    if (met.posted) used(OBSERVED.posted);
    // By kind, whether it carried anything of the person, and what became
    // of it (outbound.mjs): counts only.
    for (const [k, n] of Object.entries(outboundCounts(job))) used(`own-site posting, off the posting's sites: ${k}`, n);
  };
}

async function applyToJobFree(context, job, profile, answers) {
  const seenOff = watchOwnSite(context, job);
  let first;
  try {
    first = await applyToJobOnce(context, job, profile, answers);
  } finally {
    seenOff();
  }
  // Pressed once: never a second way in for the same posting. (A human
  // check met after the press is the employer's answer to a submission.)
  if (submitPressed(job) || first.heldAtSubmit) return first;
  // The engine's own second way in, where it has one, before anything else:
  // the reader below is a fall-back to all of the engine, never a rival to
  // a part of it that works.
  const engine = await greenhouseHosted(context, job, profile, answers, first);
  if (submitPressed(job) || engine.heldAtSubmit) return engine;
  // A page the engine's own filler could not read (no form, no button it
  // knows): the fall-back reader, where it is switched on (agent.mjs), or
  // where this run is a trial with a place left for this posting.
  await markAnsweredOnFile(job, profile, answers, engine);
  const take = fallbackTakes(job, engine);
  if (take) return await agentFallback(context, job, profile, answers, engine, take);
  return engine;
}

/**
 * Required boxes the engine left empty before any press, each of which the
 * person's own answer stack answers: the page's widget or label stopped the
 * engine, not a missing answer (agent.mjs stackAnswersAll), and the reader
 * may take it. Asked only where the reader could take the page at all;
 * marked on the outcome (not enumerable: never stored), never otherwise.
 */
async function markAnsweredOnFile(job, profile, answers, engine) {
  if (engine?.help_reason !== "incomplete" || !(trialCap(process.env.AGENT_TRIAL) || agentOn()) || fallbackFits(engine, job)) return;
  // Not where nothing could take it anyway: a job board's posting, another
  // person's round or a timed round in a trial (trialDecision, asked as if
  // the boxes were answered).
  if (trialScope(job) === "board") return;
  if (trialCap(process.env.AGENT_TRIAL) && !trialDecision({ job, outcome: { ...engine, answeredOnFile: true } }).take) return;
  const all = await stackAnswersAll(engine.note, (await agentAnswerer(profile, job, answers)).answer).catch(() => false);
  if (all) Object.defineProperty(engine, "answeredOnFile", { value: true, enumerable: false });
}

/** The most memory this process held, and its control group's peak where the machine keeps one (megabytes; null where it does not). */
function peakMemory() {
  const node = Math.round(process.resourceUsage().maxRSS / 1024);
  let group = null;
  try {
    const rel = fs.readFileSync("/proc/self/cgroup", "utf8").split("\n").map((l) => l.split(":")).find((x) => x[0] === "0")?.[2]?.trim();
    const peak = rel ? Number(fs.readFileSync(`/sys/fs/cgroup${rel === "/" ? "" : rel}/memory.peak`, "utf8")) : NaN;
    if (Number.isFinite(peak) && peak > 0) group = Math.round(peak / 1048576);
  } catch { /* not kept on this machine */ }
  return { node, group };
}

/**
 * Whether the fall-back reader takes this posting from the engine's stop,
 * and how: { trial, scope, place, cap }, or null. A trial (apply.yml's
 * agent_trial, AGENT_TRIAL here) is this run's own and bounds it whatever
 * else is set: at most its cap, never above five (agent.mjs TRIAL_MAX), in
 * the owner's own round, never a job board's posting, and only from one of
 * the reader's entry conditions. Without a trial, the repository's switch
 * (AGENT_FALLBACK), as before. Counted either way, in counts only.
 */
function fallbackTakes(job, outcome) {
  const cap = trialCap(process.env.AGENT_TRIAL);
  if (cap) {
    const d = trialDecision({ job, outcome });
    if (!d.take) {
      if (fallbackFits(outcome, job)) used(COUNTED.trialOutside);
      return null;
    }
    const place = takeTrialSlot(cap, trialDir());
    if (!place) {
      used(COUNTED.trialFull);
      console.log(`    fall-back reader trial: every one of this run's ${cap} place(s) is taken; the engine's own stop stands`);
      return null;
    }
    console.log(`    fall-back reader trial: place ${place} of ${cap} (${d.why})`);
    return { trial: true, scope: d.scope, place, cap };
  }
  if (agentOn() && fallbackFits(outcome, job)) return { trial: false, scope: trialScope(job) };
  return null;
}

/**
 * Where the employer's own page shows no form and the posting carries a
 * Greenhouse job number, the form Greenhouse hosts for the same job
 * (above): the engine's outcome, from whichever of the two got further.
 */
async function greenhouseHosted(context, job, profile, answers, first) {
  const at = String(job.apply_url || job.url || "");
  const jid = at.match(/[?&]gh_jid=(\d+)/)?.[1];
  const nothingThere =
    first.status === "needs_help" &&
    (first.help_reason === "no_form" ||
      first.help_reason === "captcha" ||
      // Elastic's own page is a careers search — three boxes and no submit —
      // so "no submit button" counts however many fields were on it.
      /No submit button found/.test(String(first.note ?? "")));
  if (!jid || !nothingThere || /greenhouse\.io/.test(at)) return first;

  const board = await greenhouseBoard(job.company);
  if (!board) return first;
  const direct = `https://boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(board)}&token=${jid}`;
  console.log(`    no form on the employer's own page; trying the Greenhouse-hosted form for the same job`);
  const second = await applyToJobOnce(context, { ...job, url: direct, apply_url: direct }, profile, answers);

  // Still nothing there means the board name was wrong; report the first.
  const stillNothing =
    second.status === "needs_help" &&
    (second.help_reason === "no_form" || /after filling 0 fields/.test(String(second.note ?? "")));
  return stillNothing ? first : second;
}

/**
 * The person's own summary of what the record knows about them
 * (knowledge.mjs knowledgeSummary): verified, derived, unknown, and the few
 * missing items worth one answer, counted against the questions forms asked
 * that nothing settled. Kept in candidate_knowledge (migration
 * 20261130140000), their own row, for the onboarding review to show them.
 * Counts only are printed.
 */
async function keepKnowledge(p) {
  const asked = ((await allRows(db, "answers?answer=eq.&select=question&order=q_key.asc", 2000).catch(() => [])) ?? []).map((r) => r.question).filter(Boolean);
  const [search] = (await db("search_config?id=eq.1&select=titles,radius_miles,include_remote,remote_ok,salary_floor").catch(() => null)) ?? [];
  const kb = buildKnowledge({ profile: p, roles: ROLE_ROWS, answers: KNOW.answers, statements: p.statements, search: search ?? null });
  const summary = knowledgeSummary(kb, asked);
  // Whether this applier answers the three former defaults from the record
  // (CANDIDATE_INTEL): the review offers the person's standing choices for
  // self-identification only once the applier follows them.
  summary.intel = { on: INTEL };
  const ok = await db("candidate_knowledge?on_conflict=user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ summary, version: summary.version, built_at: new Date().toISOString() }]),
  }).then(() => true, () => false);
  const c = summary.counts;
  console.log(ok
    ? `candidate knowledge kept: ${c.verified} verified, ${c.derived} derived, ${c.unknown} unknown, ${c.missing} worth one answer; ${c.datedRoles} of ${c.roles} job(s) dated`
    : "candidate knowledge: not kept (the table from migration 20261130140000 is not in this database yet)");
}

/**
 * The fall-back reader on a page the engine's own filler stopped on
 * (agent.mjs runAgent), in a browser window of its own whose connections
 * are held to the employer's and its hiring system's sites: every value
 * from this file's own answer stack, in applyToJobOnce's order (the rules,
 * a field's value, a saved answer, the latest job, what is left); a list's
 * line chosen by bestOption; the resume, and no other file, into the one
 * box the reader named (attachResumeOnly); the final Submit through
 * beforeFinalSubmit, and never at all in a rehearsal; the model only
 * through the shared client, for what is still unreadable, shown nothing of
 * the person. Where it gets no further than the engine did, the engine's
 * own stop is kept, with the reader's word beside it.
 */
async function agentFallback(context, job, profile, answers, first, take = { trial: false, scope: "own" }) {
  const { own, answer, sourceOf } = await agentAnswerer(profile, job, answers);
  console.log("    the engine's own filler stopped here; the fall-back reader takes the page from its start, in a browser window of its own");
  const t0 = Date.now();
  let out;
  let sealed = null;
  try {
    const chain = chainOf(job);
    sealed = await sealedContext(context.browser(), {
      chain, options: CONTEXT_OPTIONS,
      // The made-up names of the test pages are this machine, in a test only.
      lookup: process.env.APPLY_SELFTEST === "1" ? (host) => (/\.(test|localhost)$/.test(host) ? "127.0.0.1" : null) : null,
    });
    const page = await sealed.context.newPage();
    const key = modelKey();
    out = await runAgent(page, {
      job, chain, sealed,
      start: job.apply_url || job.url,
      answer, sourceOf,
      pick: (offered, want, label) => bestOption(offered, want, label) ?? null,
      // The resume into the one box the reader named, and nothing else
      // anywhere: attachResumeOnly is shown that box alone. (The PDF is
      // drawn in the engine's own window; the reader's holds only the form.)
      upload: async (frame, e) => {
        const box = await frame.locator(`[data-apn-n="${e.n}"]`).first().elementHandle({ timeout: 4000 }).catch(() => null);
        if (!box) return false;
        const one = new Proxy(frame, { get: (t, k) => (k === "$$" ? async (sel) => (String(sel) === "input[type=file]" ? [box] : []) : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
        return (await attachResumeOnly(context, frame.page(), one, own, job))?.note === "resume attached";
      },
      // A rehearsal (a run started without "submit") fills the form's first
      // screen and presses nothing after it; the gate is not even asked.
      rehearsal: DRY_RUN,
      beforeSubmit: rehearsalGate(DRY_RUN, () => beforeFinalSubmit(job, "form read by the fall-back reader")),
      // Before a way on once anything was typed: told to stop, given up on,
      // or the switch off (on a run that follows it), and nothing more is
      // pressed; the posting goes back as it was.
      mayGoOn: async () => {
        if (STOPPING.at) return heldOutcome("stopping");
        if (SUBMIT.abandoned.has(job.id)) return heldOutcome("abandoned");
        // The switch itself, read now (a stop seen at another posting's
        // button was the same switch, on a run that follows it).
        if (SUBMIT.watched) {
          const [now] = (await db("profile?id=eq.1&select=autopilot").catch(() => null)) ?? [];
          if (now && now.autopilot !== true) { SUBMIT.stopSeenAt ??= Date.now(); return heldOutcome("stopped"); }
        }
        return null;
      },
      model: key && !modelSpent() ? (prompt) => askForAgent(prompt, key) : null,
      humanCheck: (pg) => visibleCaptcha(pg),
      privates: privatesOf(own),
      maxModelCalls: Math.max(0, Number(process.env.AGENT_MAX_MODEL_CALLS || 3)),
      log: (line) => console.log(line),
    });
  } catch (e) {
    out = { status: "needs_help", help_reason: "error", stop: "its window would not open", note: `The fall-back reader stopped: ${String(e?.message ?? e).split("\n")[0].slice(0, 120)}`, agent: {} };
  } finally {
    await sealed?.close().catch(() => {});
  }
  const a = out.agent ?? {};
  const pressed = submitPressed(job);
  // A press taken for a way on, after which the employer confirmed: the
  // application is with the employer, so the press goes on the record now
  // (whatever the gate would have said, it is sent) and is counted as what
  // it is, a press that did not go through the gate.
  if (out.ungated && !DRY_RUN) await beforeFinalSubmit(job, "form the fall-back reader found sent after a way on").catch(() => null);
  const kinds = Object.entries(a.blockedBy ?? {}).map(([k, n]) => `${n} ${k}`).join(", ");
  console.log(`    fall-back reader: ${out.status}${out.help_reason ? `/${out.help_reason}` : ""}; ${a.steps ?? 0} screen(s), ${a.filled ?? 0} filled, ${a.uploads ?? 0} upload(s), ${a.modelCalls ?? 0} model call(s), ${a.cacheHits ?? 0} reused, ${a.rejected ?? 0} model choice(s) refused, ${a.blocked ?? 0} request(s) off the employer's sites refused${kinds ? ` (${kinds})` : ""}, ${a.leaked ?? 0} let through, ${a.held ?? 0} private box(es) never typed into, ${Math.round((Date.now() - t0) / 1000)}s`);
  for (const [name, n] of agentCounters(out, { first, take, pressed: pressed || Boolean(out.ungated), secs: (Date.now() - t0) / 1000, rehearsal: DRY_RUN })) used(name, n);
  // On the person's own record, never in a log: which boxes were filled and
  // where each value came from (names of boxes and sources, never a value),
  // so what was sent can be checked against the employer's confirmation.
  const filledSaid = filledNote(out.fills ?? []);
  if (out.status === "applied") {
    out.note = `Sent by the ${AGENT_MARK}${out.ungated ? " (the press that sent it was taken for a way on)" : ""}; confirmed by ${out.evidence?.by === "address" ? "the portal's confirmation address" : "the employer's confirmation words"}${out.evidence?.receipt ? ", a reference number shown" : ""}. Filled: ${filledSaid || "nothing"}.`.slice(0, 600);
  } else if (out.help_reason === "dry_run") {
    out.note = `Dry run: the ${AGENT_MARK} filled ${out.filled ?? 0} fields on the form's first screen and pressed nothing after them; did not submit. Filled: ${filledSaid || "nothing"}.`.slice(0, 600);
  }
  delete out.agent;
  delete out.fills;
  if (Array.isArray(out.unknown) && out.unknown.length) await recordUnknowns(out.unknown).catch(() => {});
  // Nothing pressed and no further than the engine got (no more boxes
  // filled): the engine's own stop stands, which the reports already know
  // how to read.
  if (!submitPressed(job) && out.status === "needs_help" && !out.heldAtSubmit && (["no_form", "error"].includes(out.help_reason) || (out.help_reason === first.help_reason && first.help_reason !== "incomplete" && (out.filled ?? 0) <= (first.filled ?? 0)))) {
    return { ...first, note: `${String(first.note ?? "").slice(0, 200)} [${AGENT_MARK}: ${String(out.stop ?? out.help_reason).slice(0, 60)}]`.slice(0, 300) };
  }
  return out;
}

/**
 * The answer stack the fall-back reader is given: the profile as this
 * posting reads it, and one question's answer in applyToJobOnce's order
 * (the rules, a field's value, a saved answer, the latest job, what is
 * left), or null where nothing on file answers it. sourceOf(label) says
 * which of those gave the last answer to a question, for the counts.
 */
async function agentAnswerer(profile, job, answers) {
  const own = forPosting(profile, job);
  await workHistory(own, job).catch(() => null);
  const saved = savedLookup(answers, job);
  const from = new Map();
  const stack = [
    ["the record and its rules", (l) => answerQuestion(l, own)],
    ["the profile", (l) => fieldValue(l, own)],
    ["a saved answer", (l) => saved(l)],
    ["the latest job on the resume", (l) => workAnswer(l, own, job).catch(() => null)],
    ["the posting", (l) => lastResort(l, own, job)],
  ];
  const answer = async (label) => {
    const l = String(label ?? "").trim();
    if (!l) return null;
    for (const [source, ask] of stack) {
      const v = await ask(l);
      if (v !== null && v !== undefined) { from.set(l, source); return v; }
    }
    return null;
  };
  return { own, answer, sourceOf: (label) => from.get(String(label ?? "").trim()) ?? null };
}

/**
 * The saved answers by question, as applyToJobOnce's lookupSaved reads
 * them (the same helpers in the same order, without its counting): exact,
 * the same question written another way, with a form's filler round it,
 * the person's own answer in other words; an answer about an employer only
 * where it was given about this one.
 */
function savedLookup(answers, job) {
  const company = job?.company ?? "";
  const exact = new Map((answers || []).map((a) => [a.q_key, a.answer]));
  const byMeaning = answerIndex(answers || [], company);
  const memory = memoryIndex(answers || [], company);
  const firmRows = savedForEmployer(answers || [], company);
  const firm = new Map(firmRows.map((a) => [a.q_key, a.answer]));
  const firmByMeaning = answerIndex(firmRows, company);
  return (label) => {
    const l = String(label ?? "").trim();
    if (!l) return null;
    if (aboutEmployer(l, company)) return (firm.has(l) ? firm.get(l) : firmByMeaning.near(l)) ?? null;
    if (exact.has(l)) return exact.get(l);
    return byMeaning.find(l) ?? byMeaning.near(l) ?? memory.find(l) ?? null;
  };
}

// Every role the owner has entered in settings, read once a run.
let ROLES;
let ROLE_ROWS = [];
async function allRoles() {
  if (ROLES !== undefined) return ROLES;
  try {
    ROLE_ROWS = (await db("experience?select=company,title,location,start_date,end_date,details&order=created_at.desc&limit=40")) ?? [];
    ROLES = rolesText(ROLE_ROWS);
  } catch {
    ROLES = ""; // the table is not there yet, or is empty
  }
  return ROLES;
}

/**
 * Make sure this job has a resume written for it before anything else reads
 * the resume: the answers, the work history and the file that is attached
 * all come from the same text, so it has to exist first.
 *
 * Most jobs used to arrive here without one. The panel writes ten at a time
 * and the queue is in the hundreds, so the general resume went in instead.
 */
const TAILORED = { already: 0, written: 0, arranged: 0, general: 0 };

/**
 * The person's own uploaded resume, fetched from their folder of the private
 * store and kept for the run. Null when there is none, or it is not a kind
 * of file a form takes.
 */
let OWN_FILE;
async function ownResumeFile(profile) {
  if (OWN_FILE !== undefined) return OWN_FILE;
  OWN_FILE = null;
  const path = String(profile.resume_file_path ?? "");
  const name = String(profile.resume_file_name ?? "").replace(/[^\w.-]+/g, "_");
  if (!path || !/\.(pdf|docx?)$/i.test(name)) return null;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/artifacts/${path.split("/").map(encodeURIComponent).join("/")}`, {
    headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${ACCESS}` },
  });
  if (!res.ok) return null;
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "own-resume-"));
  const file = nodePath.join(dir, name);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  OWN_FILE = file;
  return file;
}

async function ensureTailored(job, profile) {
  // Their own resume, as it is: nothing is written for the posting.
  if (profile.tailor_resumes === false) { TAILORED.general++; return true; }
  if (job.tailored_resume) { TAILORED.already++; return true; }
  // Mode D (resumemode.mjs): only where the person chose it, on their own key, within their own limit.
  const premium = await premiumIfChosen({ job, profile, roles: await allRoles(), db, log: console.log });
  if (premium?.text) {
    job.tailored_resume = premium.text;
    Object.assign(job, { resume_mode: "premium", resume_provider: "openai", resume_tokens: premium.usage.inputTokens + premium.usage.outputTokens, resume_cost: premium.cost });
    TAILORED.premium = (TAILORED.premium ?? 0) + 1;
    console.log(`    resume: written for this posting on the person's own key (${premium.usage.inputTokens + premium.usage.outputTokens} tokens)`);
    await db(`jobs?id=eq.${job.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ tailored_resume: premium.text, tailored_at: new Date().toISOString() }) }).catch(() => {});
    return true;
  }
  const made = await tailorResume({
    job,
    profile,
    // The roles as the person wrote them out, and what they have confirmed
    // about themselves beyond the page. Both are theirs; neither is guessed.
    roles: [await allRoles(), CONFIRMED_QUALS.length ? `ALSO CONFIRMED BY THE CANDIDATE, IN THEIR OWN WORDS\n${qualificationLines(CONFIRMED_QUALS)}` : ""].filter(Boolean).join("\n\n"),
    apiKey: process.env.GEMINI_API_KEY,
  }).catch((e) => ({ text: null, why: String(e?.message ?? e).slice(0, 40) }));
  if (!made.text) {
    // The model could not write it. The resume is still made for this
    // posting, by choosing and ordering what is already on it — which needs
    // no model and so never runs out. Held for this run only and not saved,
    // so the written version takes its place when the model is free again.
    // A resume already under headings has no date landmarks for the arranger; the master record (resumerecord.mjs) arranges it.
    // In-house tailoring v2 (resumecraft.mjs) first: a summary, headline, skills and bullet order composed for
    // this posting from the verified record only; RESUME_CRAFT=off returns to the arrangement below.
    const crafted = process.env.RESUME_CRAFT === "off" ? null : (() => { try { const r = craftResume(buildRecord(profile, ROLE_ROWS, CONFIRMED_QUALS), job, profile); return r ? { text: r.text, moved: r.moved, dropped: r.trimmed, leftOff: r.leftOff, crafted: true } : null; } catch { return null; } })();
    const arranged = crafted ?? arrangedResume(profile, job, ROLE_ROWS) ?? (() => { try { const r = smartTailor(buildRecord(profile, ROLE_ROWS, CONFIRMED_QUALS), job, profile, { bankRows: ROLE_ROWS }); return r ? { text: r.text, moved: r.moved, dropped: 0, leftOff: r.leftOff } : null; } catch { return null; } })();
    if (arranged) {
      job.tailored_resume = arranged.text;
      job.resume_arranged = true;
      TAILORED.arranged++;
      console.log(
        `    resume: ${arranged.crafted ? "tailored in-house (resumecraft.mjs)" : "arranged"} for this posting without the model (${made.why}) — ${arranged.moved} bullet(s) reordered` +
          `${arranged.dropped ? `, ${arranged.dropped} less relevant left off` : ""}${arranged.leftOff ? `, ${arranged.leftOff} role(s) left off` : ""}`,
      );
      return true;
    }
    TAILORED.general++;
    console.log(`    resume: not written for this posting (${made.why}); the resume on file is used, in the posting's wording where it applies`);
    return false;
  }
  job.tailored_resume = made.text;
  TAILORED.written++;
  const cut = made.removed.roles + made.removed.bullets + made.removed.schools;
  console.log(
    `    resume: written for this posting — ${made.roles} role(s), ${made.bullets} bullet(s)` +
      (cut ? `; ${cut} line(s) the source did not support were taken out` : "") +
      (Object.values(made.unsupported ?? {}).some(Boolean) ? `; ${Object.values(made.unsupported).reduce((a, n) => a + n, 0)} skill(s) or line(s) naming a posting keyword the person's own words do not carry were taken out` : ""),
  );
  // Kept, so the email that follows an application carries the same page.
  await db(`jobs?id=eq.${job.id}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ tailored_resume: made.text, tailored_at: new Date().toISOString() }),
  }).catch(() => {});
  return true;
}

/**
 * The posting's own words, read from its page when the queue has none.
 *
 * Workday's listing feed carries a title and a place and no description, so
 * every Workday job arrived here with nothing to write a resume to — and
 * Workday is most of the queue. The page that is open at this moment has the
 * whole posting on it.
 */
async function readPosting(page, job) {
  if (String(job.description ?? "").trim().length >= 200) return;
  const text = await until(async () => {
    const t = await page
      .evaluate(() => {
        const pick = (sel) => {
          const el = document.querySelector(sel);
          return el ? (el.innerText || "").trim() : "";
        };
        for (const sel of [
          '[data-automation-id="jobPostingDescription"]',
          '[data-automation-id="job-posting-details"]',
          ".job__description", "#job-description", ".job-description", '[class*="jobDescription" i]', '[class*="job-description" i]',
          '[itemprop="description"]', "article", "main",
        ]) {
          const t = pick(sel);
          if (t.length >= 300) return t;
        }
        return "";
      })
      .catch(() => "");
    return t.length >= 300 ? t : null;
  }, 9000, 600);
  if (!text) return;
  job.description = text.replace(/\n{3,}/g, "\n\n").slice(0, 12000);
  console.log(`    posting: read from its page (${job.description.split(/\s+/).length} words)`);
  await db(`jobs?id=eq.${job.id}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ description: job.description }),
  }).catch(() => {});
}

/** The profile as one posting's answers read it: marked with the posting's place where that is outside the United States (screening.mjs aboutUS), and with its employer (factgate.mjs statementAnswer). */
function forPosting(profile, job) {
  const elsewhere = postingCountry(job?.location);
  const out = { ...profile, posting_company: job?.company ?? profile?.posting_company ?? null };
  if (elsewhere) out.posting_country = elsewhere;
  // The posting in hand, for the questions answered from its own words
  // (its minimum qualifications, its pay: intel.mjs). Kept beside this copy
  // of the profile and never in it: what a posting says is not the person's.
  if (job) POSTING.set(out, job);
  return out;
}

/**
 * Workday's "have you previously worked for us" box, known by its id: "No"
 * only where the person said their resume lists every employer and it does
 * not name this one (factgate.mjs resume_complete); otherwise the person's.
 * Answered "No" for everybody until 29 Nov.
 */
function previousWorker(profile, label = "") {
  // The box's own words where they read as a prior-employment question;
  // otherwise as Workday usually writes it, of the employer's other
  // companies too: "Yes" where the work history names it, "No" only from
  // resume_complete in the wording that asks of the larger company
  // (answerpath.mjs).
  const p = { ...profile, statements: { ...HOLD.more.said, ...(profile?.statements ?? {}) } };
  const at = HOLD.more.at.resume_complete ?? null;
  const own = deducePrior(label, p, ROLE_ROWS, at);
  if (own) return own.answer;
  // A label that does not read (a time limit, a capacity): only the "No"
  // of never having worked there at all answers it, never a "Yes".
  const wide = deducePrior("Have you ever been employed by this employer or any of its companies?", p, ROLE_ROWS, at)?.answer ?? null;
  return wide === "No" || !String(label ?? "").trim() ? wide : null;
}

/**
 * What the applier does with a posting found on a job board, before any
 * page is opened: { job } to open the employer's own application instead,
 * { handoff: true } for the person's list, or {} for a posting not on a board.
 */
export function boardGate(job) {
  const board = boardOfPosting(job);
  if (!board) return {};
  const at = String(job.apply_url || job.url || "");
  if (at && !boardOf(at)) return { job: { ...job, ats: systemOf(at) ?? (BOARDS.includes(String(job.ats ?? "")) ? null : job.ats) } };
  // Read as widely as the routing pass reads it, under the same switch (BOARD_WIDER).
  const wide = { wide: process.env.BOARD_WIDER === "on" };
  const carried = carriedAddress(job.apply_url, wide) ?? carriedAddress(job.url, wide);
  if (carried) return { job: { ...job, apply_url: carried, ats: systemOf(carried) } };
  return { handoff: true };
}

/** The posting to the person's "apply yourself" list, with its record (board_routes). */
async function handOff(job, profile, answers, landedOn = null) {
  const board = boardOfPosting(job) ?? landedOn;
  if (!DRY_RUN) {
    const record = handoffRecord({ ...job, board }, profile, answers);
    await db("board_routes?on_conflict=user_id,job_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ job_id: job.id, board, route: "handoff", reason: landedOn ? "the employer's link went on to the job board" : "no employer address on record; the job board's page is not opened", handoff: record, decided_at: new Date().toISOString() }),
    }).catch(() => {});
  }
  used("job board posting handed to the person, not opened");
  return { status: "needs_help", help_reason: "apply_yourself", note: handoffNote({ ...job, board }) };
}

async function applyToJobOnce(context, job, profile, answers) {
  // An employer the owner has blocked: the form is never opened (blocked.mjs).
  if (isBlocked(job)) return { status: "skipped", skip_reason: BLOCKED_REASON, note: BLOCKED_REASON };
  // A job board's own posting (LinkedIn, Indeed, ZipRecruiter, Monster) is
  // never opened here: no board permits a program to apply for a person,
  // and each forbids automated access (boardroute.mjs, docs/BOARDS.md).
  // The employer's own application where its address is on record; the
  // person's "apply yourself" list, with everything ready, where it is not.
  {
    const gate = boardGate(job);
    if (gate.handoff) return await handOff(job, profile, answers);
    if (gate.job) {
      // The employer's address, put first on the record too, so what was
      // opened is what the record says (boardpass.mjs does the same).
      if (!DRY_RUN && (gate.job.apply_url !== job.apply_url || gate.job.ats !== job.ats)) await patchJob(job.id, { apply_url: gate.job.apply_url, ats: gate.job.ats }).catch(() => {});
      job = gate.job;
    }
  }
  // A posting outside the United States: "Are you legally authorized to
  // work in the country where this job is located?" is then not answered
  // from the profile's United States facts (screening.mjs aboutUS). This
  // posting's own copy; the profile itself is left as it is.
  profile = forPosting(profile, job);
  LEDGERS.delete(job?.id ?? job);
  // Counted for every posting tried, whichever way the three are answered:
  // whether its minimum qualifications can be read at all (requirements.mjs).
  {
    const read = readRequirements(job?.description ?? "");
    used(!read.found ? "posting tried: no minimum qualifications under a heading of their own" : read.unread.length || read.uncertain ? "posting tried: minimum qualifications found, not every line checkable" : "posting tried: minimum qualifications found, every line checkable");
  }
  let page = await context.newPage();
  // The latest job, read once before any box is filled: from the resume
  // written for this posting, the resume on file, the roles entered by
  // hand, and last the model. "Where have you most recently worked?" was
  // left empty on a resume that says it in its first lines, because only
  // the readers that need dates in a set shape had been asked.
  await workHistory(profile, job).catch(() => null);
  const answerMap = new Map((answers || []).map((a) => [a.q_key, a.answer]));
  // For measuring only: before a question goes to the model, was a saved
  // answer there for a closely similar question (shared words 70% or more)?
  // Says whether the matching is too strict or the question is new; it
  // never answers anything.
  const savedWords = [...answerMap.keys()].map((k) => new Set(String(k).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2)));
  const nearSaved = (label) => {
    const w = new Set(String(label ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((x) => x.length > 2));
    if (w.size < 3) return false;
    return savedWords.some((s) => { let n = 0; for (const x of w) if (s.has(x)) n++; return n / Math.max(w.size, s.size) >= 0.7; });
  };
  const askedNoting = (label) => used(nearSaved(label) ? "model asked though a closely similar saved answer existed" : "model asked a question with no similar saved answer");
  // The same answers, by the question however a form writes it (normalize.mjs).
  const answersByMeaning = answerIndex(answers || [], job?.company ?? "");
  // Which of them the model wrote, or the rules assumed, rather than the
  // person (answers.generated): used for a list only where that list has
  // the very line (options.mjs), never forced into another.
  const machineRows = (answers || []).filter((a) => a?.generated === true);
  const machineExact = new Set(machineRows.map((a) => a.q_key));
  const machineByMeaning = answerIndex(machineRows, job?.company ?? "");
  const savedByModel = (label) => {
    const l = String(label ?? "").trim();
    if (answerMap.has(l)) return machineExact.has(l);
    return machineByMeaning.near(l) !== null;
  };
  // The person's own answers by meaning, for the few questions that mean
  // one thing however worded (options.mjs meaningKey); and, for a question
  // about this employer, only the answers given where the question named it.
  const memory = memoryIndex(answers || [], job?.company ?? "");
  const firmRows = savedForEmployer(answers || [], job?.company ?? "");
  const firmMap = new Map(firmRows.map((a) => [a.q_key, a.answer]));
  const firmByMeaning = answerIndex(firmRows, job?.company ?? "");
  const lookupSaved = (label) => {
    const l = String(label ?? "").trim();
    if (!l) return null;
    // "Have you ever worked for this company?" answered once is that
    // employer's answer, not the next one's.
    if (aboutEmployer(l, job?.company ?? "")) {
      const own = firmMap.has(l) ? firmMap.get(l) : firmByMeaning.near(l);
      if (own !== null && own !== undefined) { used("answer kept from before, used again"); return own; }
      if (answerMap.has(l) || answersByMeaning.near(l) !== null) used("saved answer about another employer, not used for this one");
      return null;
    }
    if (answerMap.has(l)) { used("answer kept from before, used again"); return answerMap.get(l); }
    // The same question in another writing: capitals, punctuation, a star,
    // the employer's name, "authorised". The same words otherwise, or no match.
    {
      const same = answersByMeaning.find(l);
      if (same !== null) { used("answer kept from before, used for the same question written another way"); return same; }
    }

    // A saved answer may stand in only for very nearly the same question.
    //
    // The old rule accepted any saved key over twelve characters that was a
    // substring either way, and it answered "are you or have you ever
    // appeared on the exclusion list" with "Two Weeks". A fragment of one
    // question is not an answer to another, and on a live application that
    // is a wrong answer sent to an employer under the user's name. The rule
    // after it still took a question four-fifths inside another, so "how
    // many years of experience do you have" answered "... in sales". Now
    // only a form's filler round the same words (normalize.mjs sameQuestion).
    {
      const near = answersByMeaning.near(l);
      if (near !== null) { used("answer kept from before, used for the same question with a form's filler round it"); return near; }
    }
    // The person's own answer to the same meaning in other words.
    {
      const meant = memory.find(l);
      if (meant !== null) { used("the person's own answer, used for the same question in other words"); return meant; }
    }
    return null;
  };

  const unknown = [];
  let filled = 0;

  try {
    await page.goto(job.apply_url || job.url, {
      waitUntil: "domcontentloaded", timeout: 45000,
    });
    // An employer's link that went on to a job board: nothing on the board
    // is read, filled or pressed.
    if (boardOf(page.url())) return await handOff(job, profile, answers, boardOf(page.url()));
    phase(job.id, "opened");

    // --- blockers, before touching anything ---
    const body = (await page.innerText("body").catch(() => "")).toLowerCase();
    // A posting that is gone should be recorded as gone, not as an error.
    // remoteok says "this career opportunity is no longer available" and
    // arbeitnow says "this job posting has been removed"; neither matched, so
    // both arrived in the Attention Queue looking like applier faults.
    if (
      /no longer accepting|no longer available|has been removed|been taken down|position (has been )?filled|posting (is )?closed|expired|job not found|opportunity is no longer/.test(
        body,
      )
    ) {
      return { status: "skipped", skip_reason: "posting closed" };
    }
    // Workday's search results carry no date, so every Workday job arrives
    // undated — and the fourteen-day rule left nothing to apply to. The
    // posting page says it in words: "Posted 3 Days Ago", "Posted 30+ Days
    // Ago", "Posted Today". Read it here, record it, and hold to the rule.
    if (job.ats === "workday" && !job.posted_at) {
      const m = body.match(/posted\s+(today|yesterday|(\d+)(\+)?\s+days?\s+ago)/);
      const days = !m ? null : m[1] === "today" ? 0 : m[1] === "yesterday" ? 1 : Number(m[2]) + (m[3] ? 1 : 0);
      // The other half of the rule: recent, or closing soon. Workday says so
      // beside the end date — "End Date: December 5 (6 days left to apply)" —
      // and a posting in its last week is wanted however long it has been up.
      const left = body.match(/(\d+)\s+days?\s+left to apply/);
      const closingSoon = left !== null && Number(left[1]) <= 7;
      if (days !== null) {
        if (days > FRESH_DAYS && closingSoon) {
          // The date is left unrecorded: stored, it would rule the posting
          // out of every later claim, and this is the one case it must not.
          console.log(`    posted ${m[1]}, but closing in ${left[1]} day(s) — still wanted`);
        } else {
          const posted = new Date(Date.now() - days * 86_400_000).toISOString();
          await patchJob(job.id, { posted_at: posted }).catch(() => {});
          if (days > FRESH_DAYS) {
            return { status: "skipped", skip_reason: `posted ${m[1]}, older than ${FRESH_DAYS} days` };
          }
        }
      } else if (closingSoon) {
        console.log(`    no posted date, but closing in ${left[1]} day(s) — still wanted`);
      } else if (/job description|apply/.test(body)) {
        console.log("    this posting shows no posted date; not applying to one that cannot be shown to be recent");
        return { status: "skipped", skip_reason: "no posting date shown" };
      }
    }
    if (/already applied|you have applied/.test(body)) {
      return { status: "applied", note: "already applied previously" };
    }
    // A challenge on the screen, not a script on the page.
    //
    // This used to give up wherever any reCAPTCHA element existed, and most
    // sites load the invisible kind — a badge in the corner and a hidden
    // frame — without ever showing anyone a puzzle. Two Okta applications
    // were abandoned before a single field was looked at. Only a widget a
    // person would actually have to operate counts; if one appears later, the
    // submit path reports it then.
    if (await visibleCaptcha(page)) return { status: "needs_help", help_reason: "captcha", note: await checkNote(page, "on the posting, before any form") };
    // The form is usually behind an Apply button, and often inside an iframe.
    // Everything below works against the frame that actually holds it.
    // The posting, then the resume written to it, before anything reads the
    // resume: the answers, the work history and the attached file all come
    // from the same text.
    const FOLLOW_UP = job.source === "questionnaire";
    if (!FOLLOW_UP) {
      await readPosting(page, job);
      await ensureTailored(job, profile);
      phase(job.id, "resume ready");
    }

    // A SuccessFactors posting's Apply button opens a small menu first —
    // apply, apply with LinkedIn, apply with another site — and the entry
    // that is wanted is a plain link to a fixed address. Going to that
    // address is the same thing a person does with two clicks, without the
    // menu to misread.
    if (job.ats === "successfactors") {
      const here = page.url();
      const m = here.match(/^(https?:\/\/[^/]+(?:\/[^/?#]+)?)\/job\/[^/]+\/(\d{6,})\/?(?:[?#].*)?$/);
      if (!m) {
        // The shape of the address, so the pattern can be widened: letters
        // as "a", digits as "9". The employer's own public address.
        try {
          const u = new URL(here);
          console.log(`    successfactors: this posting's address is not the usual shape (${u.pathname.replace(/[A-Za-z]+/g, "a").replace(/\d+/g, "9").slice(0, 60)}${u.search ? "?…" : ""})`);
        } catch { /* nothing to say */ }
      }
      if (m) {
        const sfResp = await page.goto(`${m[1]}/talentcommunity/apply/${m[2]}/?locale=en_US`, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => null);
        await page.waitForTimeout(3000);
        // Every hop that address was sent through: which kind of host, the
        // shape of the path, the names (never the values) of what was passed.
        const sfHop = (addr, status) => {
          try {
            const u = new URL(addr);
            const kind = /successfactors\.|sapsf\./i.test(u.host) ? "portal" : u.host === new URL(here).host ? "site" : "elsewhere";
            return `${kind}${u.pathname.replace(/[A-Za-z]+/g, "a").replace(/\d+/g, "9").slice(0, 40)}${u.search ? `?${Array.from(u.searchParams.keys()).slice(0, 6).join("&")}` : ""}${status ? ` ${status}` : ""}`;
          } catch {
            return "?";
          }
        };
        const sfTrail = [];
        for (let r = sfResp?.request?.() ?? null; r && sfTrail.length < 8; r = r.redirectedFrom()) {
          const res = await r.response().catch(() => null);
          sfTrail.unshift(sfHop(r.url(), res?.status?.()));
        }
        const landed = hostOf(page.url()) ?? "";
        const there = /successfactors\.|sapsf\./i.test(landed) || (await page.$("#username, #fbclc_userName, input[type=password]").catch(() => null));
        console.log(`    successfactors: went to the posting's own apply address; ${there ? "the portal's sign-in is up" : "it did not lead to the portal, going back to the posting"}`);
        if (!there) {
          // Where that address led instead, by shape: letters as "a", digits
          // as "9". Then back to the posting.
          const shapeOf = (addr) => {
            try {
              const u = new URL(addr);
              return `${u.pathname.replace(/[A-Za-z]+/g, "a").replace(/\d+/g, "9").slice(0, 70)}${u.search ? "?…" : ""}`;
            } catch {
              return "?";
            }
          };
          const ledTo = shapeOf(page.url());
          await page.goto(here, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
          await page.waitForTimeout(2000);
          // A posting that has been taken down sends its address to the
          // search page, where "Apply now" belongs to some other job.
          const back = page.url();
          const gone =
            !back.includes(`/${m[2]}`) ||
            /no longer (available|accepting|open|posted)|has been (filled|closed|removed)|position (is|has been) closed|job (has )?expired|could not be found|page not found/i.test(
              ((await page.innerText("body").catch(() => "")) || "").slice(0, 6000),
            );
          const routes = await page
            .evaluate((id) =>
              Array.from(document.querySelectorAll("a[href], button"))
                .filter((a) => /apply/i.test((a.innerText || "").trim()) && (a.innerText || "").trim().length < 40)
                .slice(0, 6)
                .map((a) => {
                  const href = a.getAttribute("href") || "";
                  let path = "";
                  try { path = new URL(href, location.href).pathname; } catch { path = ""; }
                  return `${a.tagName.toLowerCase()}:${(a.innerText || "").trim().slice(0, 16)}:${path.replace(/[A-Za-z]+/g, "a").replace(/\d+/g, "9").slice(0, 50)}${href.includes(id) ? " (this job)" : ""}`;
                }),
              m[2],
            )
            .catch(() => []);
          console.log(`    successfactors: that address led to ${ledTo} by way of ${JSON.stringify(sfTrail)}; the posting is at ${shapeOf(back)}${gone ? " — taken down" : ""}; ways to apply on it: ${JSON.stringify(routes)}`);
          if (gone) return { status: "skipped", skip_reason: "the posting is no longer on the employer's careers site" };
          // The page's own link for this job, pressed as a person would
          // press it — with the cookie banner out of the way first, since a
          // site may hold the application back until that is answered.
          await dismissBanners(page).catch(() => {});
          const own = await page.$(`a[href*="/apply/${m[2]}"], a[href*="${m[2]}"][href*="apply" i]`).catch(() => null);
          if (own) {
            const [tab] = await Promise.all([
              page.context().waitForEvent("page", { timeout: 7000 }).catch(() => null),
              own.click({ timeout: 4000 }).catch(() => own.evaluate((a) => a.click()).catch(() => {})),
            ]);
            const on = tab ?? page;
            await on.waitForLoadState("domcontentloaded", { timeout: 20000 }).catch(() => {});
            await on.waitForTimeout(4000);
            const got = await on
              .evaluate(() => ({
                heads: Array.from(document.querySelectorAll("h1, h2")).map((h) => (h.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean).slice(0, 4),
                password: !!document.querySelector("input[type=password]"),
                boxes: document.querySelectorAll("input:not([type=hidden]), select, textarea").length,
                frames: document.querySelectorAll("iframe").length,
              }))
              .catch(() => null);
            console.log(`    successfactors: pressing the posting's own link ${tab ? "opened a new tab" : "stayed in this tab"} at ${sfHop(on.url())}; it shows ${JSON.stringify(got)}`);
            if (tab) {
              if (got?.password || /successfactors\.|sapsf\./i.test(hostOf(on.url()) ?? "")) page = tab;
              else await tab.close().catch(() => {});
            }
          }
        }
      }
    }

    let revealed = await revealForm(page);
    let form = revealed.frame;
    // The application may have opened in another tab; everything after this
    // must act on that one.
    page = revealed.page;

    // Oracle asks who is applying before it shows the application.
    if (/\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "")) {
      // One at a time per portal. The code Oracle emails names the employer
      // and nothing else, so with two AutoZone applications at this step
      // together, two codes arrive in the same minute and neither worker
      // can tell which is its own: one typed the other's and was refused,
      // the other waited for a "newer" code that never came. Taking turns,
      // the newest code is always the one just asked for.
      const start = await withHostLock(hostOf(page.url()) ?? "oracle", () => oracleStart(page, profile, job));
      if (start.stop) return start.stop;
      // The application draws itself after the code is accepted; a look
      // taken at once finds the three boxes that have arrived so far.
      await page.waitForSelector('input[id^="lastName"], input[type=file]', { state: "attached", timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      form = (await richestFrame(page)).frame;
    }

    // A federal application goes through the applicant's own government
    // sign-in, with a code from their phone. Seen on the page, that
    // application is the owner's to open; it is filed as that and not tried
    // again, and the posting stays where the owner can see it.
    if (/(^|\.)login\.gov$/i.test(hostOf(page.url()) ?? "") || (/(^|\.)usajobs\.gov$/i.test(hostOf(page.url()) ?? "") && /\/(applicant|account|login)/i.test(page.url()))) {
      return { status: "needs_help", help_reason: "owner_signin", note: "This one is sent through USAJOBS with your own login.gov sign-in. Open it to apply; the posting and its closing date are kept here." };
    }

    // iCIMS asks for an email before it shows anything else.
    // Known by the screen itself, whatever address serves it: employers put
    // this portal behind their own names.
    {
      const door = await icimsDoor(page, profile);
      if (door.stop) return door.stop;
      if (door.passed) {
        revealed = await revealForm(page);
        form = revealed.frame;
        page = revealed.page;
      }
    }

    // The sign-in wall is checked HERE, after the clicks, not before them.
    //
    // It used to be checked against the job description page, where there is
    // no password field to find — so it always concluded there was no wall
    // and ensureAccount never ran. revealForm then clicked through to
    // Workday's Create Account screen, and the generic fill loop met it with
    // no answer for "password": email filled, two required fields short,
    // every large employer stopping in the same place for the same reason.
    // Waited for, not asked once. A registration screen often paints its
    // email field first and its password field a beat later, and revealForm
    // returns the moment three fields exist — so an instant check can miss
    // the wall entirely and leave the fill loop to meet it with no answer for
    // "password". That is Church & Dwight stopping on "1 required item still
    // empty: password" while this check had already said there was no wall.
    const wall = await form
      .waitForSelector("input[type=password]", { timeout: 4000, state: "attached" })
      .catch(() => null);

    if (wall) {
      // ADP's own sign-in or registration: not guessed, whatever the
      // setting. What it asks for is recorded by shape, and it is the
      // person's to do.
      const adp = await adpSignInWall(page);
      if (adp) return adp;
      if (profile.create_accounts !== true) {
        return {
          status: "needs_help",
          help_reason: "login",
          note: "This portal needs an account. Turn on account creation in Settings to let the applier register.",
        };
      }
      const account = await ensureAccount(page, profile, job);
      if (!account.ok) {
        return {
          status: "needs_help",
          help_reason: account.reason === "email_verification" ? "email_verification" : "login",
          note:
            account.reason === "email_verification"
              ? "Registered, but the portal emailed a verification code. The account is saved in Settings."
              : signInWallNote(account),
        };
      }
      // Registered or signed in. The application itself is a step further on,
      // so look for it again rather than filling the registration screen.
      await page.waitForTimeout(2000);
      revealed = await revealForm(page);
      form = revealed.frame;
      page = revealed.page;
    }

    // A sign-up page where the application should be, on a site other than
    // the posting's own that its Apply led to (a job board, signupwall.mjs):
    // handed to the person as that board's wall before anything is typed
    // into it. Read once the password wall above has had its wait, so a
    // registration screen that draws its password a beat late is never
    // taken for one.
    const hereHost = (() => { try { return hostOf(form.url()); } catch { return hostOf(page.url()); } })();
    const ownHosts = [job.url, job.apply_url].map((u) => hostOf(u)).filter(Boolean);
    if (!wall && (!job.ats || job.ats === "none") && hereHost && !ownHosts.includes(hereHost)) {
      const shape = await form
        .evaluate(() => {
          const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none"; };
          const labelOf = (e) => (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.innerText) || e.closest("label")?.innerText || "";
          return {
            path: location.pathname,
            headings: Array.from(document.querySelectorAll("h1, h2, h3")).filter(vis).map((h) => (h.innerText || "").replace(/\s+/g, " ").trim().slice(0, 120)).slice(0, 6),
            boxes: Array.from(document.querySelectorAll("input, textarea, select")).filter(vis).map((e) => ({ type: e.tagName === "INPUT" ? (e.type || "text") : e.tagName === "SELECT" ? e.type : "textarea", said: [e.name, e.id, e.placeholder, e.getAttribute("aria-label"), labelOf(e)].filter(Boolean).join(" ").toLowerCase().slice(0, 160) })),
            text: (document.body?.innerText ?? "").slice(0, 3000),
          };
        })
        .catch(() => null);
      const why = signUpWall(shape);
      if (why) {
        console.log(`    the page is a board's sign-up, not an application (${why}); handed to the person, nothing typed`);
        return { status: "needs_help", help_reason: "login", note: SIGNUP_NOTE };
      }
    }

    // Why a field was passed over, counted rather than narrated. "filled 0
    // fields" says nothing about whether the form was wrong, the labels were
    // unreadable, or every answer was simply missing from the profile — and
    // those need completely different fixes.
    const skips = { no_label: 0, invisible: 0, disabled: 0, prefilled: 0, no_answer: 0 };
    const seenLabels = [];
    const unlabelled = [];
    const groupsSeen = new Set();
    const hidden = [];
    const unanswered = [];

    // --- resume file: write it to disk and attach it ---
    // A cloud browser CAN set a file input (unlike a Chrome extension, where
    // only a human gesture can). This is the main thing the cloud agent does
    // that the extension cannot.
    //
    // Every step here used to fail silently: a swallowed catch, and nothing
    // in the log either way. So a run that attached no resume at all looked
    // identical to one that did, and an ATS rejecting the submission for a
    // missing resume looked like no reason at all.
    // Tried again on every wizard step, not once per application. Workday's
    // file input lives on "My Experience", which is page TWO — a single check
    // before the first fill reports "no file input on this form" for every
    // Workday job there is, and then the application is rejected for having
    // no resume on it.
    let resumeNote = "no file input on this form";
    let resumeWanted = false;
    // Questions about who the owner is that ended up holding an answer other
    // than theirs. Nothing is sent while there is one.
    const wrongHeld = [];
    // What the portal itself refused to move past, in its own words. Worth
    // more than any guess the applier makes about whether a form is complete.
    let blockedBy = [];
    // The refusal of the screen the form is on now (cleared when a screen moves on): what a stop note adds (stopnote.mjs).
    let refusedHere = [];

    // --- fill, across multiple pages if needed ---
    let retries = 0;
    let settles = 0;
    let lastRefusal = null;
    // J&J advanced eight times and was still going when the loop ended.
    for (let step = 0; step < 14; step++) {
      const filledAtStart = filled;
      // A later screen may have a place for the letter that the screen with
      // the resume did not.
      if (resumeNote === "resume attached") await attachCoverLetter(context, page, form, profile, job).catch(() => 0);
      if (resumeNote !== "resume attached") {
        const r = await attachResume(context, page, form, profile, job);
        if (r.wanted) {
          resumeWanted = true;
          resumeNote = r.note;
          console.log(`    step ${step + 1}: ${r.note}`);
          // Oracle reads the uploaded resume into the form, and takes its
          // time. Whatever is typed before it finishes is drawn over when it
          // does — a country and a dialling code that were there at the
          // first look and gone at the last, fourteen rounds running, with
          // "We couldn't import your profile" on the page. Nothing is filled
          // until the reading has ended one way or the other.
          if (r.note === "resume attached" && /\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "")) {
            const tiles = async () => (await form.$$(".apply-flow-profile-item-tile, [class*='profile-item-tile']").catch(() => [])).length;
            const before = await tiles();
            const t0 = Date.now();
            let ended = "the wait ran out";
            let lastChange = Date.now();
            let seenTiles = before;
            while (Date.now() - t0 < 75_000) {
              const body = ((await form.evaluate(() => document.body.innerText || "").catch(() => "")) || "").toLowerCase();
              if (/couldn'?t import your profile|could not import your profile|unable to import/.test(body)) { ended = "the portal says it could not read the resume"; break; }
              // Busy means something a person could see turning. A mark of
              // "loading" left in the page and drawn nowhere kept this wait
              // going for its whole 75 seconds on a form that had nothing
              // more to read in.
              const busy = await form
                .evaluate(() =>
                  Array.from(document.querySelectorAll('[class*="spinner" i], [class*="loading" i], [aria-busy="true"]')).filter((n) => {
                    const r = n.getBoundingClientRect();
                    const st = getComputedStyle(n);
                    return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity || 1) > 0;
                  }).length,
                )
                .catch(() => 0);
              const now = await tiles();
              if (now !== seenTiles) { seenTiles = now; lastChange = Date.now(); }
              // Entries drawn, and nothing has changed for eight seconds.
              if (now > before && Date.now() - lastChange > 8000) { ended = `${now - before} entr${now - before === 1 ? "y" : "ies"} read in`; break; }
              // Nothing at all happening for twenty seconds: it is not coming.
              if (!busy && now === before && Date.now() - t0 > 20_000) { ended = "nothing was read in"; break; }
              // Said to be busy, and nothing drawn in forty seconds: the
              // busy mark is the page's furniture, not the reading.
              if (busy && now === before && Date.now() - t0 > 40_000) { ended = "nothing was read in, though the page still showed a busy mark"; break; }
              await page.waitForTimeout(1500);
            }
            await page.waitForTimeout(3000);
            console.log(`    oracle: waited ${Math.round((Date.now() - t0) / 1000)}s for the portal to finish reading the resume — ${ended}`);
          }
        }
      }
      // Entries Workday's reader of the resume left half-filled.
      if (/myworkdayjobs\.com$|myworkdaysite\.com$/i.test(hostOf(page.url()) ?? "")) {
        filled += await workdayWorkHistory(page, form, profile).catch(() => 0);
        filled += await workdaySigning(page, form, profile).catch(() => 0);
      }

      const controls = await form.$$("input, select, textarea");
      // The page's own lists (a <select>) that nothing on file settles and
      // a model may choose: put to it together after the walk, one call for
      // the page (answerManyFromResume), as the button-lists are below.
      const pageLists = [];

      for (const el of controls) {
        try {
          const type = await el.getAttribute("type");
          if (["hidden", "submit", "button", "file", "image", "reset"].includes(type)) continue;
          // A radio or checkbox the user can plainly see is often invisible
          // to Playwright: Workday hides the native input and styles a
          // sibling, so isVisible() is false on a control that is right
          // there on the screen. Four such fields were skipped as "invisible"
          // on a form the portal then refused to advance. Judge those two by
          // whether their enclosing widget is on the screen.
          if (!(await el.isVisible().catch(() => false))) {
            const painted =
              (type === "radio" || type === "checkbox") &&
              (await el
                .evaluate((n) => {
                  // Around it, or beside it: newer Greenhouse boards hide the
                  // native box and draw a label next to it that points at it
                  // by id. Four such boxes were skipped as invisible on a
                  // required list, twice, in live rounds (selftest: regions).
                  const box =
                    n.closest("label, [data-automation-id], [role=radiogroup]") ??
                    (n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null);
                  if (!box) return false;
                  const r = box.getBoundingClientRect();
                  return r.width > 0 && r.height > 0;
                })
                .catch(() => false));
            if (!painted) {
              skips.invisible++;
              // One of these is the "Have you worked here before?" group the
              // portal keeps rejecting, and counting them says nothing about
              // which. Record the first few so the next run names them.
              if (hidden.length < 5) {
                hidden.push(
                  await el
                    .evaluate((n) => ({
                      tag: n.tagName,
                      type: n.getAttribute("type"),
                      id: n.getAttribute("data-automation-id") ?? n.id ?? null,
                      parent:
                        n.parentElement?.getAttribute("data-automation-id") ??
                        n.parentElement?.tagName ??
                        null,
                    }))
                    .catch(() => ({ tag: "?" })),
                );
              }
              continue;
            }
          }
          if (!(await el.isEnabled().catch(() => false))) { skips.disabled++; continue; }

          const name = (await el.getAttribute("name")) || "";
          if (/honeypot|bot[-_]?field|leave[-_]?blank/i.test(name)) continue;

          const label = await el.evaluate(readLabel);

          // A honeypot that says so in words rather than in its name.
          //
          // Workday's reads "Enter website. This input is for robots only, do
          // not fill it in." The answer table maps any label containing
          // "website" to the portfolio URL, so this was being filled — with a
          // real URL, on a field whose entire purpose is to catch anything
          // that fills it. Every Workday registration would have been thrown
          // out as a bot the moment the passwords started working, and the
          // rejection would have looked like nothing at all.
          if (label && /robots? only|do not fill|don'?t fill|leave (this )?(field )?(blank|empty)/i.test(label)) {
            continue;
          }

          if (!label) {
            skips.no_label++;
            // A real Greenhouse form returned 30 fields and not one label, so
            // the extractor is missing something the markup does carry.
            // Record what the first few actually look like instead of
            // guessing at it from the outside.
            if (unlabelled.length < 4) {
              unlabelled.push(
                await el
                  .evaluate((e) => {
                    const a = {};
                    for (const n of e.getAttributeNames()) {
                      if (/^(class|style|value)$/.test(n)) continue;
                      a[n] = (e.getAttribute(n) || "").slice(0, 40);
                    }
                    return {
                      tag: e.tagName,
                      attrs: a,
                      parentText: (e.parentElement?.innerText || "").replace(/\s+/g, " ").slice(0, 60),
                    };
                  })
                  .catch(() => ({ tag: "?" })),
              );
            }
            continue;
          }
          // A box that says it is a trap is left alone. Oracle labels its
          // own "honeypot": filling it is how a form tells a script from a
          // person, and the application is then thrown away without a word.
          if (/honey-?pot/i.test(label)) continue;
          if (seenLabels.length < 12) seenLabels.push(label.slice(0, 48));

          const tag = await el.evaluate((e) => e.tagName);

          // checkboxes: only consent boxes
          if (type === "checkbox") {
            // Self-identification offered as "mark all that apply".
            //
            // "How would you describe your racial/ethnic background?" is a
            // row of checkboxes on Greenhouse, not a dropdown, so nothing
            // here touched it and the form stopped. The profile already
            // holds the answer the candidate gave, so this ticks the box
            // that matches what THEY said — it is their answer being
            // entered, not a guess about them. Where nothing matches it is
            // left alone, as every self-identification is.
            // The question, which is not on the box.
            //
            // `label` was doing two jobs here: naming the question ("does
            // this mention race?") and naming the option ("does this box say
            // White?"). On a Greenhouse demographic group the box's label IS
            // the option and the question is on the container, so one of the
            // two was always wrong. They are separate now.
            const grp =
              // A box that is one of a named list ("tools[]") or carries a
              // board's own id in its label is an option, however long its
              // words are; the question is still on the group.
              label && label.trim().length > 8 && !/^question_\d+|\[\]|\b[0-9a-f]{8}-[0-9a-f]{4}-/.test(label.trim()) &&
              !/^(none of|none apply|not applicable)/i.test(label.trim())
                ? null
                : await el.evaluate(readGroupQuestion).catch(() => null);
            const asks = grp?.ask ? `${grp.ask} ${label ?? ""}` : label;
            if (grp?.ask && groupsSeen.size < 6 && !groupsSeen.has(grp.ask)) {
              groupsSeen.add(grp.ask);
              console.log(
                `    group asks "${grp.ask.slice(0, 64)}" offering ${JSON.stringify(grp.options)}`,
              );
            }

            // "Please confirm whether any of the below applies to you. Select
            // all that apply" — a list of restrictions with "None of the
            // above" at the end, and a follow-up for anyone who ticked
            // something else. Two Databricks applications stopped on it.
            // None is the answer unless something on file says otherwise.
            // "Please indicate which, if any, of these countries you are a
            // citizen of" — a few countries and "None of the above". A fact
            // about the person, so never assumed: the saved answer is the
            // box ticked, and where there is none the panel is asked, once,
            // with the form's own options.
            if (/\bcitizen/i.test(String(asks)) && /which, if any|any of the following|all that apply/i.test(String(asks))) {
              const seen = await el
                .evaluate((n) => {
                  const byFor = n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null;
                  const own = (byFor?.innerText || n.labels?.[0]?.innerText || n.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
                  const all = Array.from((n.closest("fieldset") ?? n.parentElement?.parentElement)?.querySelectorAll("label") ?? [])
                    .map((l) => (l.innerText || "").replace(/\s+/g, " ").trim())
                    .filter((t) => t && t.length < 60);
                  return { own: own.length < 80 ? own : "", all: Array.from(new Set(all)).slice(0, 12) };
                })
                .catch(() => ({ own: "", all: [] }));
              const whole = String(asks).replace(/\s+/g, " ").trim();
              const q = (seen.own && whole.toLowerCase().endsWith(seen.own.toLowerCase())
                ? whole.slice(0, whole.length - seen.own.length)
                : whole
              ).trim().slice(0, 200);
              // One citizenship and no other is "none of the above" to a
              // list of other countries; that much the profile can say.
              const saved = String(lookupSaved(q) ?? (/^united states only$/i.test(String(profile.citizenship ?? "")) ? "none of the above" : "")).trim().toLowerCase();
              if (!saved) {
                if (!unknown.some((u) => u.question === q)) unknown.push({ question: q, type: "select", options: seen.all });
              } else if (seen.own && (saved === seen.own.toLowerCase() || (/^none\b/.test(saved) && /^none\b/i.test(seen.own)))) {
                if (!(await el.isChecked().catch(() => false)) && (await checkBox(el, label))) filled++;
              }
              continue;
            }

            if (
              /appl(y|ies) to you|select all that apply|prior question|previous question|any of the (below|following)/i.test(String(asks)) &&
              /^(none of the above|none of these|none apply|none|not applicable|n\/?a)\b/i.test(String(label ?? "").trim())
            ) {
              if (!(await el.isChecked().catch(() => false))) {
                console.log(`    assumed "${String(label).trim().slice(0, 24)}" for "${String(asks).slice(0, 50)}"`);
                if (await checkBox(el, label)) filled++;
              }
              continue;
            }

            // "What type of employment are you seeking? (Select all that
            // apply)" — Full-Time, Part-Time, Campus Program. TD Bank stopped
            // on it twice. The answer is the kind of job being applied for:
            // what the posting says it is, and full-time where it does not
            // say. Only that one box is ticked.
            if (
              /type of (employment|position|work|job)s? (are you|you are|you're) (seeking|looking|interested)|(seeking|looking for|interested in) (a )?(full|part)[- ]?time|employment (type|preference)s? .{0,40}(seeking|select)/i.test(String(asks)) &&
              !has(asks, "race", "ethnic", "gender", "veteran", "disability")
            ) {
              const exact = await el
                .evaluate((n) => {
                  const byFor = n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null;
                  const t = (byFor?.innerText || n.labels?.[0]?.innerText || n.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
                  return t.length >= 2 && t.length < 80 ? t : "";
                })
                .catch(() => "");
              // Failing a label of its own, what follows the question.
              const own = (exact || String(label ?? "").split(/[?)]/).pop() || "").trim().toLowerCase();
              const posting = `${job?.title ?? ""} ${String(job?.description ?? "").slice(0, 6000)}`;
              const partOnly = /\bpart[- ]?time\b/i.test(posting) && !/\bfull[- ]?time\b/i.test(posting);
              if ((partOnly ? /^part[- ]?time\b/ : /^full[- ]?time\b/).test(own)) {
                if (!(await el.isChecked().catch(() => false))) {
                  console.log(`    the kind of employment sought: "${partOnly ? "Part-Time" : "Full-Time"}", as the posting is`);
                  if (await checkBox(el, label)) filled++;
                }
              }
              continue;
            }

            if (has(asks, "race", "racial", "ethnic", "ethnicity", "hispanic", "latino",
                           "gender", "veteran", "disability", "disabilities")) {
              const want = answerQuestion(asks, profile);
              // The box's OWN words. On Workday's disability form every box
              // reads back the whole group — all three options run together
              // — so matching against that text matches the first box
              // whatever the answer is. The label tied to this one box says
              // which option it is.
              const exact = await el
                .evaluate((n) => {
                  const byFor = n.id ? document.querySelector(`label[for="${CSS.escape(n.id)}"]`) : null;
                  const t = (byFor?.innerText || n.labels?.[0]?.innerText || n.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
                  return t.length >= 2 && t.length < 200 ? t : "";
                })
                .catch(() => "");
              const own = String(exact || label || "").toLowerCase();
              let target = norm(want);
              // A yes or a no ticks only the box that says yes or no. As a
              // loose match, "no" is also the last two letters of "Latino".
              // The panel's disability answer is the form's own sentence
              // ("No, I do not have a disability…") or the older bare word;
              // either way it is one of three things.
              const declines = /not (want|wish) to answer|decline|prefer not/.test(target);
              if (/disab/i.test(String(asks)) && !declines) {
                if (/^yes\b/.test(target)) target = "yes";
                else if (/^no\b/.test(target)) target = "no";
              }
              const yesNo = /^(yes|no)$/.test(target);
              const mine =
                target &&
                (declines && /disab/i.test(String(asks))
                  ? /not (want|wish) to answer|decline|prefer not/.test(own)
                  : yesNo
                  // The option is what follows the question: "Please check
                  // one of the boxes below: No, I do not have a disability".
                  ? new RegExp(`^${target}\\b`).test(norm(own.slice(Math.max(own.lastIndexOf(":"), own.lastIndexOf("?")) + 1)))
                  : norm(own).includes(target) ||
                  target.includes(norm(own)) ||
                  // "White (United States of America)" against a box reading
                  // "White": the first word carries the answer.
                  (target.split(" ")[0]?.length > 3 && norm(own).startsWith(target.split(" ")[0])));
              if (!mine && selfIdSeen.size < 8 && !selfIdSeen.has(own)) {
                selfIdSeen.add(own);
                // Shape only: whether there is an answer on file and how this
                // box ends, never what the answer is.
                console.log(`    self-identified: box ending "${own.slice(-34)}" does not match the answer on file (${target ? `${target.split(" ").length} word(s)` : "none"})`);
              }
              if (mine && !(await el.isChecked().catch(() => false))) {
                console.log(`    self-identified "${String(label).slice(0, 30)}" from the profile`);
                if (await checkBox(el, label)) filled++;
              }
              continue;
            }

            // "I currently work here" is what removes the end-date boxes the
            // portal then demands. Without it a current job is asked for an
            // end date that does not exist.
            if (has(asks, "currently work", "current position", "i currently",
                           "present position", "current job", "still work")) {
              const w = await workHistory(profile, job);
              if (w?.current && !(await el.isChecked().catch(() => false))) {
                if (await checkBox(el, label)) filled++;
              }
              continue;
            }
            // A question answered by ticking one box out of several.
            //
            // Ryder asks "What are your relocation preferences?" over a row of
            // checkboxes — "Not willing to relocate", and the ways of being
            // willing. Nothing here read that as a question at all, so a form
            // with every other field filled stopped on it. The question is
            // put to the same answer chain as any other; the box that says
            // what the answer says is the one ticked. A "No" ticks the
            // refusing option; anything else has to match the option's words.
            {
              const whole = String(label ?? "").trim();
              const cut = whole.match(/^(.{8,}?(?:\?|\((?:select|check|mark|choose|tick) all that apply\)|:))\s*(.{2,})$/i);
              const q = grp?.ask ?? cut?.[1] ?? null;
              const opt = grp?.ask ? whole : cut?.[2] ?? null;
              // "Please outline your general availability (select all that
              // apply)" over mornings, evenings, weekends. Applying is
              // already the claim to be available for the job's hours; every
              // real option is ticked and "none" is not.
              if (q && opt && /\bavailab/i.test(q) && /all that apply|general availability|which (days|shifts|times)|when (are|can) you/i.test(q)) {
                if (!/^(none|not available|unavailable|other|n\/?a)\b/i.test(opt.trim()) && !(await el.isChecked().catch(() => false))) {
                  console.log(`    assumed "${opt.slice(0, 30)}" for "${q.slice(0, 50)}"`);
                  if (await checkBox(el, label)) filled++;
                }
                continue;
              }
              if (
                q && opt &&
                // Anything that reads as a consent is left to the consent
                // rule below, which ticks it for what it is.
                !/agree|consent|acknowledg|certif|\bterms\b|privacy|attest|authoriz|accept|arbitration|\bpolicy\b|\bnotice\b/i.test(q)
              ) {
                const want = answerQuestion(q, profile) ?? lookupSaved(q) ?? lastResort(q, profile, job);
                if (want) {
                  const w = norm(want);
                  const o = norm(opt);
                  const refuses = /^(no|not|none|never|unwilling|unable|n\/a)\b|\b(not|never|unwilling|unable)\b/.test(o);
                  // One answer under its several spellings (normalize.mjs):
                  // a profile that says "US" answers a list that offers
                  // "United States". The box's label as read here may carry
                  // its field name after the words, so the words alone are
                  // tried too.
                  // The words are what comes before the first thing that
                  // is plainly a field's name or id: "usa question_6896[]
                  // question_6896_1" is the option "usa". (Seen live: a list
                  // offering "USA" to an answer of "United States".)
                  const optWords = String(opt).split(/\s+/).reduce((acc, w) => (acc.done || /[_\[\]]|^[a-z]+-?\d{2,}|^\d{5,}$/i.test(w) ? { ...acc, done: true } : { words: [...acc.words, w], done: false }), { words: [], done: false }).words.join(" ").trim();
                  const mine =
                    o === w ||
                    sameAnswer(want, opt, q) || sameAnswer(want, optWords, q) ||
                    (w === "no" && refuses) ||
                    (w !== "no" && w !== "yes" && w.length > 3 && (o.includes(w) || w.includes(o)));
                  if (mine && !(await el.isChecked().catch(() => false))) {
                    console.log(`    assumed "${opt.slice(0, 30)}" for "${q.slice(0, 50)}"`);
                    if (await checkBox(el, label)) filled++;
                  }
                  // Said once for each list: what was on file and how the
                  // list's first box read, so a list that ends with nothing
                  // ticked can be told from one that was never answered.
                  if (!TICK_SAID.has(q)) {
                    TICK_SAID.add(q);
                    console.log(`note: a list to tick, "${q.slice(0, 60)}": on file ${shownWant(want)}; its first box reads "${opt.slice(0, 40)}"${mine ? " and was ticked" : ""}`);
                  }
                  continue;
                }
                // Nothing on file answers it, and it is a list to tick from:
                // "Which of these systems have you worked with? (check all
                // that apply)". Read off the group once, as a row of pick-one
                // buttons is: the option the resume's own words back, or the
                // list's own "none". Never for a question about the person.
                if (grp?.ask && Array.isArray(grp.options) && grp.options.length >= 2 && !NEVER_INFER.test(grp.ask)) {
                  const key = `tick:${grp.ask}`;
                  if (!RADIO_PICKS.has(key)) {
                    const resume = job?.tailored_resume || profile?.resume_text;
                    RADIO_PICKS.set(key, evidenceOption(grp.ask, grp.options.map(String), resume));
                  }
                  const picked = RADIO_PICKS.get(key);
                  if (picked) {
                    // The box's label as read here carries its field name
                    // after the words; the option is how it begins.
                    if ((norm(opt) === norm(picked) || norm(opt).startsWith(norm(picked) + " ")) && !(await el.isChecked().catch(() => false))) {
                      console.log(`    tick-from-list "${grp.ask.slice(0, 34)}" -> "${String(picked).slice(0, 24)}"`);
                      if (await checkBox(el, label)) filled++;
                    }
                    continue;
                  }
                }
              }
            }

            // The words an employer actually uses on the box that has to be
            // ticked before a form will submit. The portal said it plainly:
            // "Candidate AI Usage Attestation: * | I agree | This field is
            // required." — and "attestation" was in none of these.
            // Reading the GROUP here, not the box.
            //
            // The last Greenhouse blocker turned out to be this: a box whose
            // own label is the server's field name and whose text — "By
            // clicking accept, you agree that any disputes related to your
            // application..." — lives on the container. "agree" was already
            // in this list and matched nothing, because nothing was reading
            // the sentence that contains it. Splitting question from option
            // fixed the self-identification branch above and left this one
            // still looking at the box.
            // Agreeing to be sent things is not agreeing to the application.
            //
            // "I agree to receive DuPont careers alerts" has "agree" in it and
            // sits beside an email box on the posting page; ticking it signs
            // the owner up for a mailing list in their own name. A box that
            // offers alerts, a newsletter or texts is left alone unless the
            // form itself marks it as required.
            if (/\b(job|career)s? alerts?\b|newsletter|marketing|promotion|talent (community|network)|text messages?|\bsms\b|subscribe|receive (e-?mails?|updates|news|offers)/i.test(String(asks))) {
              const must =
                (await el.getAttribute("required").catch(() => null)) !== null ||
                (await el.getAttribute("aria-required").catch(() => null)) === "true";
              if (!must) continue;
            }

            if (has(asks, "agree", "consent", "acknowledge", "acknowledgement", "certify",
                           "terms", "privacy", "accurate", "attestation", "attest",
                           "policy", "notice", "understand", "have read", "authorize",
                           "disclosure", "confirm", "how we interview", "i accept",
                           "accept", "arbitration", "disputes", "dispute resolution")) {
              if (!(await el.isChecked())) {
                if (await checkBox(el, label)) filled++;
              }
            }
            continue;
          }

          if (type === "radio") {
            // A radio's own label is "Yes" or "No". The QUESTION is on the
            // group around it, so asking the input what it is asking gets
            // back "yes", which answers nothing — and that is why "have you
            // worked here before" was rejected on every single pass while
            // the radio for it sat right there in the walk, visible and
            // enabled. Climb to whatever carries the actual wording.
            let question = label;
            let groupId = null;
            // A Lever card: the radio's label is its option ("Yes, I will
            // require sponsorship") and the group's name is cards[<id>][field0];
            // the question is the card's label (production, 30 Nov 20:59 UTC).
            const cardAsk = await el
              .evaluate((n) => {
                const c = n.closest("li.application-question, .application-question");
                const lab = c?.querySelector(".application-label");
                if (!lab || lab.contains(n)) return null;
                const q = (lab.innerText ?? "").replace(/\s+/g, " ").replace(/[*✱]/g, "").trim();
                return q.length > 3 ? q.slice(0, 140) : null;
              })
              .catch(() => null);
            if (cardAsk) question = cardAsk;
            else if (!question || question.trim().length < 8 || /^(yes|no)\b/i.test(question.trim())) {
              const g = await el
                .evaluate((n) => {
                  let box = n.parentElement;
                  for (let d = 0; box && d < 6; d++, box = box.parentElement) {
                    const text = (box.getAttribute("aria-label") ?? box.innerText ?? "")
                      .replace(/\s+/g, " ")
                      .trim();
                    const id = box.getAttribute("data-automation-id") ?? box.id ?? null;
                    if (text.replace(/\b(yes|no)\b/gi, "").trim().length > 8) {
                      return { id, text: text.slice(0, 140) };
                    }
                    if (id && d >= 2) return { id, text: text.slice(0, 140) };
                  }
                  return null;
                })
                .catch(() => null);
              if (g) {
                groupId = g.id;
                question = g.text || question;
              }
            }

            // A list of ages to pick one's own from: each button is an age,
            // the question is "I am…", and what is on file answers the same
            // thing asked another way — whether the person is eighteen. The
            // one button that is eighteen or over is that answer.
            if (/(^|\D)(1[4-9]|2[01])\b.{0,14}\b(years?|yrs?)\b|\b(under|over)\s+(1[4-9]|2[01])\b/i.test(String(label ?? ""))) {
              const opts = await el
                .evaluate((n) => {
                  const name = n.getAttribute("name");
                  if (!name) return [];
                  return Array.from(document.querySelectorAll(`input[type=radio][name="${CSS.escape(name)}"]`)).map((r) =>
                    (r.labels?.[0]?.innerText ?? r.closest("label")?.innerText ?? r.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim(),
                  );
                })
                .catch(() => []);
              const adult = /^(y|true)/i.test(String(answerQuestion("are you at least 18 years of age", profile) ?? ""));
              const k = ageOption(opts, adult);
              if (k >= 0) {
                const mine = String(label || "").replace(/\s+/g, " ").trim().toLowerCase();
                const pick = String(opts[k]).toLowerCase();
                if (mine === pick || mine.startsWith(pick + " ")) {
                  console.log(`    pick-one of ages: the one that is eighteen or over, as the answer on file says`);
                  if (await checkBox(el, label)) filled++;
                }
                continue;
              }
            }

            const want =
              answerQuestion(question, profile) ??
              (/previousworker|previouslyworked|formeremployee|rehire/i.test(String(groupId ?? ""))
                ? previousWorker(profile, question)
                : null) ??
              lookupSaved(question) ??
              lastResort(question, profile, job);
            // A pick-one that is not a yes or a no — "How many accounts were
            // in your most recent book?" over "Under 50", "50 to 150",
            // "300+". Each button's own label is one of the sizes, so the
            // question has to be read off the group and put to the whole
            // list at once; two finished applications stopped on exactly
            // this. Worked out once for the group, then each button is
            // matched against it as the walk reaches it.
            let picked = null;
            if (!want) {
              const grp = await el
                .evaluate((n) => {
                  const name = n.getAttribute("name");
                  if (!name) return null;
                  const all = Array.from(document.querySelectorAll(`input[type=radio][name="${CSS.escape(name)}"]`));
                  if (all.length < 2 || all.length > 12) return null;
                  const labelOf = (r) => (r.labels?.[0]?.innerText ?? r.closest("label")?.innerText ?? r.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
                  const options = all.map(labelOf).filter(Boolean);
                  let box = n.closest("fieldset, [role=radiogroup], [role=group]") ?? n.parentElement;
                  let text = "";
                  for (let d = 0; box && d < 6; d++, box = box.parentElement) {
                    text = (box.querySelector("legend, label:not(:has(input)), [class*=label i], [class*=question i]")?.innerText ?? box.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
                    if (!text) {
                      let whole = (box.innerText ?? "").replace(/\s+/g, " ").trim();
                      for (const o of options) whole = whole.replace(o, " ");
                      text = whole.replace(/\s+/g, " ").trim();
                    }
                    if (text.length > 12 && !options.includes(text)) break;
                  }
                  return { name, options, text: text.slice(0, 200) };
                })
                .catch(() => null);
              if (grp && grp.options.length >= 2 && grp.text) {
                if (!RADIO_PICKS.has(grp.name)) {
                  const resume = job?.tailored_resume || profile?.resume_text;
                  RADIO_PICKS.set(grp.name, NEVER_INFER.test(grp.text) ? null : (rangeOption(grp.text, grp.options, profile) ?? evidenceOption(grp.text, grp.options, resume)));
                }
                picked = RADIO_PICKS.get(grp.name);
                if (picked) question = grp.text;
              }
            }
            if (!want && !picked) continue;
            if (picked) {
              // The button's label as read here may carry its field's name
              // after the words ("under 50 question_123 …"): the option is
              // how it begins. Read as the whole label, the chosen option
              // matched no button and the form said "Please select an option".
              const mine = String(label || "").replace(/\s+/g, " ").trim().toLowerCase();
              const pick = String(picked).replace(/\s+/g, " ").trim().toLowerCase();
              if (mine === pick || mine.startsWith(pick + " ")) {
                console.log(`    pick-one "${String(question).slice(0, 34)}" -> "${String(picked).slice(0, 24)}"`);
                if (await checkBox(el, label || question)) filled++;
              }
              continue;
            }

            // Workday stores these as true/false and shows them as Yes/No.
            const val = String((await el.getAttribute("value")) || "").toLowerCase();
            const own = String(label || "").trim().toLowerCase();
            const target = String(want).trim().toLowerCase();
            const matches =
              own.startsWith(target) ||
              val === target ||
              (target === "no" && val === "false") ||
              (target === "yes" && val === "true");

            if (matches) {
              console.log(`    yes/no "${String(question).slice(0, 34)}" -> "${target}"`);
              if (await checkBox(el, label || question)) filled++;
            }
            continue;
          }

          if (tag === "SELECT") {
            const current = await el.inputValue().catch(() => "");
            if (current) continue;
            const ruled = answerQuestion(label, profile) ?? fieldValue(label, profile);
            const savedHere = ruled == null ? lookupSaved(label) : null;
            let want = ruled ?? savedHere ?? lastResort(label, profile, job);
            const from = ruled != null ? "rules" : savedHere != null ? (savedByModel(label) ? "generated" : "confirmed") : want != null ? "rules" : null;
            // The list's own lines, read for what each means (options.mjs):
            // the line the record settles; an earlier machine answer only
            // where this list has its very line; work authorisation,
            // sponsorship, citizenship and two-part questions only from the
            // record or the person.
            const lines = (await el.evaluate((sel) => Array.from(sel.options).map((o) => o.text)).catch(() => [])).map((t) => String(t ?? "").trim()).filter(Boolean);
            const read = lines.length >= 2 ? chooseKnown({ question: label, options: lines, profile, posting: job, want, wantFrom: from, facts: { degree: highestDegree(profile?.resume_text ?? "") }, know: knowCtx(profile) }) : null;
            if (read?.pick) want = read.pick;
            else if (read && want != null && (from === "generated" || (["compound", "workauth", "sponsorship", "citizenship"].includes(topicOf(label)) && read.route === "person"))) {
              console.log(`    select "${label.slice(0, 28)}": no line of this list means the answer in hand (${read.rule})`);
              want = null;
            }
            if (!want) {
              const offered = lines.filter((t) => !/^[-–—\s]*(please )?(select|choose)\b/i.test(t));
              if (read?.route === "model" && process.env.GEMINI_API_KEY && offered.length >= 2 && offered.length <= 40 && !NEVER_INFER.test(label)) {
                pageLists.push({ el, label, offered });
                continue;
              }
              unknown.push({ question: label.slice(0, 200), type: "select", ...(lines.length ? { options: offered } : {}) });
              continue;
            }
            let ok = await el
              .selectOption({ label: String(want) })
              .then(() => true)
              .catch(() => false);

            // The same matcher the dropdowns use, which knows that "No" can
            // read "Not to my knowledge" and an agreement can read "I
            // acknowledge". This branch had its own loose includes() and
            // nothing else, so a plain <select> asking to acknowledge an
            // interview policy stopped three Greenhouse applications while
            // the answer table had already decided to agree to it.
            if (!ok) {
              const texts = await el
                .evaluate((sel) => Array.from(sel.options).map((o) => o.text))
                .catch(() => []);
              const hit = bestOption(
                texts.map((t, i) => ({ el: i, text: String(t ?? "").trim() })),
                want,
                label,
              );
              if (hit) {
                ok = await el
                  .selectOption({ label: hit.text })
                  .then(() => true)
                  .catch(() => false);
                if (!ok) {
                  ok = await el
                    .evaluate((sel, t) => {
                      const o = Array.from(sel.options).find((o) => o.text.trim() === t);
                      if (!o) return false;
                      sel.value = o.value;
                      sel.dispatchEvent(new Event("change", { bubbles: true }));
                      return true;
                    }, hit.text)
                    .catch(() => false);
                }
                if (ok) console.log(`    select "${label.slice(0, 28)}" -> "${hit.text.slice(0, 28)}"`);
              }
            }

            if (ok) { filled++; used(read?.route === "saved" || from === "confirmed" || from === "generated" ? Q_SAVED : Q_RULES); }
            else unknown.push({ question: label.slice(0, 200), type: "select" });
            continue;
          }

          // Oracle's self-identification lists are chosen from by the
          // routine written for Oracle's lists. The general way typed
          // "Male", pressed the first row offered and got "Female" — caught
          // and emptied, but it stopped the application all the same.
          if (/\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "") && /^(US-STANDARD-ORA_|country-\d+$|country-codes-dropdown)/i.test(String((await el.getAttribute("id").catch(() => "")) ?? ""))) continue;

          // Workday's "Would you be willing to share your Facebook profile
          // with us?" is a box for a web address, not a yes or a no: a word
          // typed into it is refused as an address, and the whole step with
          // it. A LinkedIn address on file is entered; the others are left
          // empty, and anything already typed into them is taken out.
          {
            const sid = String((await el.getAttribute("id").catch(() => "")) ?? "");
            const soc = sid.match(/^socialNetworkAccounts--(\w+?)Account$/i);
            if (soc || /willing to share your \w+ profile/i.test(String(label))) {
              const which = String(soc?.[1] ?? String(label).match(/share your (\w+) profile/i)?.[1] ?? "").toLowerCase();
              const addr = which === "linkedin" && /^https?:\/\//i.test(String(profile.linkedin_url ?? "")) ? String(profile.linkedin_url) : "";
              const held = String(await el.inputValue().catch(() => "")).trim();
              if (held !== addr) {
                await el.fill(addr, { timeout: 3000 }).catch(() => {});
                if (addr) filled++;
              }
              continue;
            }
          }

          // "Other Agency", beside a list of veterans' or disability
          // employment agencies: the name of an agency that sent the
          // applicant. None did, so it stays empty — and whatever an earlier
          // attempt wrote there is taken out, since a sentence in that box
          // is refused for its length and the whole form with it.
          if (/\bother agency\b|employment support agency/i.test(String(label))) {
            const held = String(await el.inputValue().catch(() => "")).trim();
            if (held && (await el.getAttribute("role").catch(() => null)) !== "combobox") await el.fill("", { timeout: 3000 }).catch(() => {});
            continue;
          }

          // text-ish
          const existing = await el.inputValue().catch(() => "");
          // Something already there that is longer than the box allows was
          // put there by an earlier attempt, and the form will refuse it.
          {
            const max = Number(await el.getAttribute("maxlength").catch(() => "")) || 0;
            if (existing && max > 0 && existing.length > max) {
              await el.fill("", { timeout: 3000 }).catch(() => {});
              continue;
            }
          }
          // A phone box that shows its own pattern — "(___) ___-____" — holds
          // something and no number. Taken as already filled, it was left
          // as it was, and ADP's first screen answered "Mobile Number is
          // required" to a form with everything else on it. The number is
          // typed in, key by key, as the pattern expects.
          // The same where it holds only a country's dialling code: "+1".
          // And on ADP, where a number put into the box whole is shown and
          // not taken: its component listens for keys. Typed again, once.
          const onAdp = /(^|\.)adp\.com$/i.test(hostOf(page.url()) ?? "");
          const boxKey = `${job.id}:${(await el.getAttribute("id").catch(() => "")) || (await el.getAttribute("name").catch(() => "")) || label.slice(0, 30)}`;
          // Its name and email boxes are the same: with the phone typed, the
          // screen's complaint moved on to "Email is required" over an email
          // that was plainly there. Each is typed once, key by key.
          if (onAdp && (type === "text" || type === "email" || !type) && !RETYPED.has(boxKey)) {
            let value = fieldValue(label, profile) ?? (existing && existing.trim() ? existing : null);
            // Under the other address where ADP has refused the first: in
            // this run, or on an earlier one that put this posting back.
            if (ADP_ALIAS.use && (type === "email" || /e-?mail/i.test(label)) && adpAlias(profile.email)) {
              value = adpAlias(profile.email);
              console.log("    ADP: the email box is given the mailbox's plus-address");
            }
            if (value) {
              RETYPED.add(boxKey);
              await el.click({ timeout: 3000 }).catch(() => {});
              await page.keyboard.press("Control+A").catch(() => {});
              await page.keyboard.press("Backspace").catch(() => {});
              await el.type(String(value), { delay: 25 }).catch(() => {});
              await el.press("Tab").catch(() => {});
              filled++;
              continue;
            }
          }
          const adpPhone = type === "tel" && onAdp && !RETYPED.has(boxKey);
          if (adpPhone) {
            RETYPED.add(boxKey);
            await el.click({ timeout: 3000 }).catch(() => {});
            await page.keyboard.press("Control+A").catch(() => {});
            await page.keyboard.press("Backspace").catch(() => {});
          }
          if (type === "tel" && (adpPhone || (existing && existing.trim() && existing.replace(/\D/g, "").length < 7))) {
            const digits = String(profile.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
            if (digits) {
              await el.click({ timeout: 3000 }).catch(() => {});
              await el.press("End").catch(() => {});
              await el.type(digits, { delay: 35 }).catch(() => {});
              await el.press("Tab").catch(() => {});
              filled++;
              console.log(`    typed the phone number into a box that shows its own pattern; it now holds ${String(await el.inputValue().catch(() => "")).replace(/\D/g, "").length} digit(s)`);
            }
            continue;
          }
          // A previous employer's address block (employerhistory.mjs,
          // paylocity.mjs): only a confirmed or exactly settled address is
          // typed; the home address never is, and nothing is guessed.
          if (isPaylocityHost(hostOf(page.url())) && addressKind(await el.getAttribute("id").catch(() => null), label)) {
            const block = await historyBlockOf(el);
            const boxId = String((await el.getAttribute("id").catch(() => null)) ?? "");
            const idShape = boxId.replace(/\d+/g, "#").replace(/[^a-z#-]/gi, "").slice(0, 60) || "no id";
            // Another block's address (education, references): never the home address; the person's.
            if (block?.kind === "other") { console.log(`    paylocity: an address box of another block left as it is (${idShape})`); continue; }
            if (block) {
              if (!HISTORY_SHAPES.has(job.id)) {
                HISTORY_SHAPES.add(job.id);
                console.log(`    paylocity: a previous employer's address block (${idShape}), its employer ${block.employer ? "named" : "not found"}; the entry's other boxes: ${JSON.stringify(await historyEntryShapes(page))}`);
              }
              if (existing && existing.trim()) { skips.prefilled++; continue; }
              const got = await fillHistoryBox(page, el, block, label, profile, job);
              console.log(`    previous employer's address: "${label.slice(0, 20)}" ${got.how}`);
              if (got.ok) filled++;
              continue;
            }
          }
          if (existing && existing.trim()) { skips.prefilled++; continue; }
          const want =
            answerQuestion(label, profile) ??
            fieldValue(label, profile) ??
            lookupSaved(label) ??
            (await workAnswer(label, profile, job)) ??
            lastResort(label, profile, job) ??
            // A list with nothing on file for it is still opened and read:
            // what it offers often settles it — a notice with one answer,
            // the levels of education, the places one might be.
            // A list that asks who the applicant is, with nothing on file
            // for it — "Are you Hispanic/Latino?", "Select up to 2
            // ethnicities" — is declined in the list's own words, which the
            // chooser finds from any declining answer. Never a guess.
            (DECLINE_BY_DEFAULT && (await el.getAttribute("role").catch(() => null)) === "combobox" && selfIdTopic(label) && !/\b(pronoun)/i.test(label)
              ? "Prefer not to answer"
              : null) ??
            ((await el.getAttribute("role").catch(() => null)) === "combobox" ? listProbe(label, profile) : null) ??
            // A list with a question over it and nothing on file: opened,
            // read, and closed again, and answered as a row of buttons with
            // the same question would be — the line the resume's own words
            // back, or the list's own "none". "Which of the following
            // repairs have you done hands-on?" stopped four of one
            // employer's forms. Never for a question about the person.
            // A required list of subjects of study, and no subject on file or
            // readable from the resume: the list's own "Other" is chosen where
            // it has one, and nothing where it has not. A subject is never
            // picked for someone.
            (await (async () => {
              if ((await el.getAttribute("role").catch(() => null)) !== "combobox") return null;
              if (!/^\s*(discipline|field of study|major|area of study)\b/i.test(label)) return null;
              await el.click({ force: true, timeout: 3000 }).catch(() => {});
              const seen = await popupOptions(form, el).catch(() => []);
              await page.keyboard.press("Escape").catch(() => {});
              const texts = seen.map((o) => o.text).filter(Boolean);
              const other = texts.find((t) => /^\s*(other|not listed|not applicable|n\/?a|none)\b/i.test(t)) ?? texts.find((t) => /^\s*general studies\s*$/i.test(t));
              console.log(`    "${label.slice(0, 24)}" has no subject on file; its list of ${texts.length} ${other ? `offers "${other.slice(0, 24)}"` : "offers no \"Other\""}`);
              return other ?? null;
            })()) ??
            (await (async () => {
              if ((await el.getAttribute("role").catch(() => null)) !== "combobox") return null;
              if (NEVER_INFER.test(label) || selfIdTopic(label)) return null;
              // "Do you hold any of these credentials?" is the same kind of
              // question, and so is any list that takes more than one answer.
              if (!/\b(which|what|where)\b[^?]{3,}\?|\ball that apply\b|\bwhich of the following\b|\bany of (these|the following)\b|question_\d+\[\]/i.test(label)) return null;
              await el.click({ force: true, timeout: 3000 }).catch(() => {});
              const seen = await popupOptions(form, el).catch(() => []);
              await page.keyboard.press("Escape").catch(() => {});
              const texts = seen.map((o) => o.text).filter(Boolean);
              if (texts.length < 2 || texts.length > 40) return null;
              return evidenceOption(label.replace(/\s+question_\d+.*$/, ""), texts, job?.tailored_resume || profile?.resume_text);
            })());
          if (want) {
            // A Workday "search" field is a combobox, not a text box.
            //
            // "How did you hear about us?" and "Country Phone Code" both
            // arrive as inputs with search in their label, and typing into
            // one leaves the question unanswered: the value is only taken
            // once an option from the dropdown is chosen. Those two were the
            // last required fields standing between a filled form and a
            // submitted one.
            const combo =
              (await el.getAttribute("role").catch(() => null)) === "combobox" ||
              (await el.getAttribute("aria-haspopup").catch(() => null)) === "listbox" ||
              (await el.getAttribute("aria-autocomplete").catch(() => null)) !== null ||
              /\bsearch\b/.test(label);

            // "Title: Doctor / Miss / Mr. / Mrs. / Ms." is a form of address,
            // not a job title. Given the job title, the chooser took the
            // first thing offered and a rehearsal wrote "Doctor". Nobody's
            // form of address is on file, so it is left empty, and emptied
            // if an earlier visit put something there.
            if (combo && /^(title|prefix|salutation|honorific|name prefix)\b/.test(label) && !/job|position|current|role|desired/.test(label)) {
              const held = String(await el.inputValue().catch(() => "")).trim();
              if (held) {
                await el.fill("", { timeout: 3000 }).catch(() => {});
                await page.keyboard.press("Tab").catch(() => {});
                console.log(`    "${label.slice(0, 20)}" is a form of address; cleared what was there`);
              }
              continue;
            }

            // Oracle's country box: typed into by the general chooser, it
            // offered nothing, and the keys pressed next took the first
            // country on the full list — "Afghanistan", in a rehearsal.
            // oracleAddress chooses it by its exact name instead.
            if (combo && /\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "") && /^country\b/.test(label) && !/phone|code/.test(label)) {
              continue;
            }

            // Paylocity's home address block (paylocity.mjs): its line takes
            // what is typed; its pick-ones are chosen only by an exact line.
            if (combo && isPaylocityHost(hostOf(page.url())) && homeBox(await el.getAttribute("id").catch(() => null))) {
              const got = await fillHomeBox(page, el, want);
              console.log(`    paylocity: "${label.slice(0, 20)}" ${got.how}`);
              if (got.ok) filled++;
              continue;
            }

            // Oracle's address boxes offer suggestions but take what is
            // typed; the general chooser waits for a suggestion to pick and
            // leaves them empty.
            if (combo && /\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "") && /address|zip|postal|city/i.test(label)) {
              // Typed as a person types, then the first suggestion taken:
              // it is the portal's own spelling of the address just typed,
              // and the box keeps nothing until one is chosen.
              await el.click({ timeout: 3000 }).catch(() => {});
              await el.fill("", { timeout: 3000 }).catch(() => {});
              await el.type(String(want), { delay: 45 }).catch(() => {});
              await page.waitForTimeout(1800);
              const open = (await el.getAttribute("aria-expanded").catch(() => null)) === "true";
              if (open) {
                await page.keyboard.press("ArrowDown").catch(() => {});
                await page.keyboard.press("Enter").catch(() => {});
              } else {
                await page.keyboard.press("Tab").catch(() => {});
              }
              await page.waitForTimeout(700);
              const kept = String(await el.inputValue().catch(() => "")).trim();
              console.log(`    oracle: "${label.slice(0, 20)}" ${open ? "took a suggestion" : "had no suggestions"}; ${kept ? "holds a value" : "is empty"}`);
              if (kept) { filled++; continue; }
            }

            if (combo && /field of study|major|area of study|discipline/i.test(label)) {
              const got = await workdayStudyPrompt(form, page, label, String(want));
              if (got !== null) {
                console.log(`    combo "${label.slice(0, 34)}" study -> ${got} selected`);
                if (got > 0) { filled++; continue; }
              }
            }

            if (combo && /\bskills?\b/i.test(label)) {
              const got = await workdaySkillsPrompt(form, page, label, skillTerms(profile, job));
              if (got !== null) {
                console.log(`    combo "${label.slice(0, 34)}" skills -> ${got} selected`);
                if (got > 0) { filled++; continue; }
              }
            }

            if (combo && /hear about|source/i.test(label)) {
              const got = await workdaySourcePrompt(form, page, label, want, job?.company ?? "");
              if (got !== null) {
                console.log(`    combo "${label.slice(0, 34)}" wanted ${shownWant(want)} -> ${got} selected`);
                if (got > 0) filled++;
                // Answered or not, it stops here. The general chooser below
                // ends by taking whatever a list offers first, and for this
                // question an empty box is better than an untrue one.
                continue;
              }
            }

            if (combo) {
              let node = el;
              // Chosen with the keyboard, not by hunting the page for options.
              //
              // Searching the whole form for [role=option] found ANOTHER
              // widget's list: "How did you hear about us?" was offered
              // "United States of America (+1)" — the country code
              // dropdown's options — and clicked it. That is worse than
              // leaving the field blank, and it would have gone out on a real
              // application.
              //
              // Looked up afresh every time, never through the handle we
              // started with.
              //
              // Workday re-renders this widget as you type, which detaches
              // that handle — and a detached handle makes every later press,
              // click and evaluate quietly do nothing. That is why the count
              // kept reading null here while the completeness check read
              // "0 items selected" from the same field moments later, and why
              // each fallback appeared to run and change nothing.
              // Identified by whichever of the two it actually carries.
              //
              // The last attempt looked only at data-automation-id, which
              // this input does not have — the descriptor's "source--source"
              // came from its plain id. So no selector was built, the count
              // never ran, and country phone code, which HAD been working,
              // started reporting nothing either.
              const autoId = await node.getAttribute("data-automation-id").catch(() => null);
              const domId = await node.getAttribute("id").catch(() => null);
              const sel = autoId
                ? `[data-automation-id="${autoId}"]`
                : domId
                  ? `[id="${domId}"]`
                  : null;

              // The element the field walk reached is not always the one the
              // widget listens to.
              //
              // This label appears twice on the page, and the copy being
              // typed into sits OUTSIDE the multiselect — which is why the
              // count could never be read from it, while the completeness
              // check, holding the other copy, reads "0 items selected"
              // perfectly well. Typing into the wrong twin explains every
              // attempt at this field.
              const insideWidget = await node
                .evaluate((n) => !!n.closest('[data-automation-id="multiselectInputContainer"]'))
                .catch(() => false);

              if (!insideWidget) {
                const key = label.toLowerCase().split(/\s+/).slice(0, 4).join(" ");
                const handle = await form
                  .evaluateHandle((k) => {
                    const boxes = Array.from(
                      document.querySelectorAll('[data-automation-id="multiselectInputContainer"]'),
                    );
                    for (const b of boxes) {
                      const ctx = (
                        b.parentElement?.innerText ??
                        b.innerText ??
                        ""
                      ).toLowerCase();
                      if (ctx.includes(k)) return b.querySelector("input");
                    }
                    return null;
                  }, key)
                  .catch(() => null);
                const twin = handle?.asElement();
                if (twin) {
                  console.log(`    using the widget's own input for "${label.slice(0, 28)}"`);
                  node = twin;
                }
              }

              // Of several elements sharing the id, the one inside the widget.
              const freshEl = async () => {
                if (!sel) return node;
                const all = await form.$$(sel).catch(() => []);
                for (const e of all) {
                  if (await e.evaluate((n) => !!n.closest('[data-automation-id="multiselectInputContainer"]')).catch(() => false)) return e;
                }
                return all[0] ?? null;
              };

              // The count is read from the widget, however it has to be found.
              //
              // Workday gives the source box and its twin the same id, so a
              // lookup by id lands on whichever comes first in the page — the
              // copy outside the widget — and reads nothing. The count then
              // came back null on a click that had selected, the code took
              // that for a miss, retyped, and pressed Enter over its own
              // answer. So: every element with that id, then the live handle,
              // then the widget whose surroundings carry the question.
              const labelKey = label.toLowerCase().split(/\s+/).slice(0, 4).join(" ");
              const chosenCount = async () => {
                const viaPage = await form
                  .evaluate(
                    ({ s, k }) => {
                      const read = (box) => {
                        const m = (box?.innerText ?? "").match(/(\d+)\s+items?\s+selected/i);
                        return m ? Number(m[1]) : null;
                      };
                      const W = '[data-automation-id="multiselectInputContainer"]';
                      if (s) {
                        for (const nd of document.querySelectorAll(s)) {
                          const n = read(nd.closest(W));
                          if (n !== null) return n;
                        }
                      }
                      for (const box of document.querySelectorAll(W)) {
                        let ctx = box.parentElement;
                        for (let d = 0; ctx && d < 3; d++, ctx = ctx.parentElement) {
                          if (ctx.querySelectorAll(W).length > 1) break;
                          if ((ctx.innerText ?? "").toLowerCase().includes(k)) {
                            const n = read(box);
                            if (n !== null) return n;
                            break;
                          }
                        }
                      }
                      return null;
                    },
                    { s: sel, k: labelKey },
                  )
                  .catch(() => null);
                if (viaPage !== null) return viaPage;
                return await node
                  .evaluate((n) => {
                    const box = n.closest('[data-automation-id="multiselectInputContainer"]');
                    const m = (box?.innerText ?? "").match(/(\d+)\s+items?\s+selected/i);
                    return m ? Number(m[1]) : null;
                  })
                  .catch(() => null);
              };

              // Arrow-down and Enter are handled by the widget that has
              // focus, so there is nothing to scope and nothing to mistake.
              await node.click({ force: true, timeout: 4000 }).catch(() => {});
              await node.fill("", { timeout: 3000 }).catch(() => {});
              await node.type(String(want), { delay: 40 }).catch(() => {});
              await page.waitForTimeout(1500);

              let clickedText = null;

              // Look at the list before pressing anything at it.
              //
              // Every failure on this field has been the keyboard acting on
              // a widget that was not listening, and the log could only say
              // "empty" afterwards. Reading the options says what the
              // employer actually offers — "Company website" is one
              // employer's wording, not every employer's — and clicking one
              // is a thing that either visibly works or visibly does not.
              let offered = await popupOptions(form, node);

              // A narrower term when the full one finds nothing. "Princeton
              // Township" is how a profile writes it and "Princeton" is how a
              // location picker lists it, and an async search that matches
              // nothing simply returns an empty list with no explanation.
              if (!offered.length) {
                const short = String(want).trim().split(/\s+/)[0];
                if (short && short.toLowerCase() !== String(want).trim().toLowerCase()) {
                  await node.fill("", { timeout: 3000 }).catch(() => {});
                  await node.type(short, { delay: 40 }).catch(() => {});
                  offered = await popupOptions(form, node);
                  if (offered.length) {
                    console.log(`    "${label.slice(0, 28)}" found options under "${short}"`);
                  }
                }
              }

              // A subject is searched by its words, one at a time.
              //
              // Ryder's subject list runs to hundreds and only shows what the
              // search matches. "Law & Justice Studies" matches nothing and
              // neither need its first word alone, while "Justice" finds
              // "Criminal Justice" at once.
              // A school is on the list under the employer's wording of its
              // name, not the resume's. One employer's list said "No Items."
              // to the name five times over, entry after entry, and a
              // finished application stopped there twice. So the name is
              // asked for by its own distinctive words, one at a time, and
              // where the list holds none of them, by the list's own entry
              // for a school that is not on it.
              if (
                /\b(school|university|college|institution)\b/i.test(label) &&
                !/high school (name|diploma)|type of school/i.test(label) &&
                (await chosenCount()) === 0 &&
                !(offered.length && bestOption(offered, want, label))
              ) {
                const plain = schoolNameOnly(want);
                const words = plain
                  .split(/[^A-Za-z]+/)
                  .filter((w) => w.length > 3 && !/^(university|college|institute|school|state|community|campus|main)$/i.test(w));
                const asks = [...new Set([plain, ...words, "Other", "Not Listed"])].filter(Boolean);
                for (const word of asks) {
                  const last = /^(other|not listed)$/i.test(word);
                  await node.fill("", { timeout: 3000 }).catch(() => {});
                  await node.type(word, { delay: 40 }).catch(() => {});
                  await node.press("Enter").catch(() => {});
                  await page.waitForTimeout(1500);
                  if (((await chosenCount()) ?? 0) > 0) {
                    clickedText = word;
                    offered = [];
                    console.log(`    "${label.slice(0, 28)}" the portal took the school ${last ? "as one not on its list" : "by a word of its name"}`);
                    break;
                  }
                  const seen = (await popupOptions(form, node)).filter((o) => o.text && !/^no items/i.test(o.text));
                  const pick = last
                    ? seen.find((o) => /^(other|not listed|school not listed|unlisted)/i.test(o.text.trim()))
                    : schoolOption(seen, plain);
                  if (pick) {
                    const inner = await pick.el.$('[data-automation-id="promptOption"]').catch(() => null);
                    try {
                      await (inner ?? pick.el).click({ timeout: 3000 });
                    } catch {
                      await (inner ?? pick.el).click({ force: true, timeout: 3000 }).catch(() => {});
                    }
                    await page.waitForTimeout(900);
                    if (((await chosenCount()) ?? 0) === 0) {
                      await page.keyboard.press("Enter").catch(() => {});
                      await page.waitForTimeout(700);
                    }
                    if (((await chosenCount()) ?? 0) > 0) {
                      clickedText = pick.text;
                      offered = [];
                      console.log(`    "${label.slice(0, 28)}" school chosen from ${seen.length} offered${last ? ", as one not on the list" : ""}`);
                      break;
                    }
                  }
                }
              }

              if (
                /field of study|major|discipline|area of study|concentration/i.test(label) &&
                !(offered.length && bestOption(offered, want, label))
              ) {
                const tries = String(want)
                  .split(/[^A-Za-z]+/)
                  .filter((w) => w.length > 3 && !/^(studies|study|general|science|sciences|arts)$/i.test(w));
                for (const word of tries) {
                  await node.fill("", { timeout: 3000 }).catch(() => {});
                  await node.type(word, { delay: 40 }).catch(() => {});
                  // Workday's list only searches when Enter is pressed; until
                  // then it goes on showing the top of the alphabet. A search
                  // with exactly one result selects it outright.
                  if ((await chosenCount()) !== null) {
                    await node.press("Enter").catch(() => {});
                    await page.waitForTimeout(1500);
                    if (((await chosenCount()) ?? 0) > 0) {
                      clickedText = word;
                      offered = [];
                      console.log(`    "${label.slice(0, 28)}" found a subject under "${word}" and the portal took it`);
                      break;
                    }
                  }
                  const seen = await popupOptions(form, node);
                  if (seen.length && bestOption(seen, want, label)) {
                    offered = seen;
                    console.log(`    "${label.slice(0, 28)}" found a subject under "${word}"`);
                    break;
                  }
                }
              }

              // Then with nothing typed at all.
              //
              // A search box filters, so typing an answer the list does not
              // contain hides every option there is. "How we interview..."
              // wants "I acknowledge" and the answer on file is "Yes":
              // typing Yes left no options, so nothing could be chosen and
              // the field reported empty for four rounds. Cleared, the list
              // shows everything and bestOption knows that an agreement can
              // read "I acknowledge".
              if (!offered.length && !clickedText) {
                await node.fill("", { timeout: 3000 }).catch(() => {});
                await node.click({ force: true, timeout: 3000 }).catch(() => {});
                offered = await popupOptions(form, node);
                if (offered.length) {
                  console.log(
                    `    "${label.slice(0, 28)}" shows ${offered.length} option(s) with the box cleared`,
                  );
                }
              }

              // Then by the toggle beside the box.
              //
              // "How we interview..." reports aria-expanded="false" with no
              // aria-controls after both of the attempts above: the list is
              // not hidden or filtered, it never opened. Greenhouse's newer
              // select is a text input next to a chevron button — the field
              // descriptor showed INPUT:text[combobox] and BUTTON:button in
              // the same container — and the list opens from the button.
              //
              // Only a button that looks like a disclosure is clicked: no
              // visible text, or it says so with aria-haspopup/aria-expanded,
              // and never a submit. A form container also holds "Remove file"
              // and the submit button, and clicking either of those here
              // would be worse than leaving the field empty.
              if (!offered.length && !clickedText) {
                const handle = await node
                  .evaluateHandle((input) => {
                    let box = input.parentElement;
                    for (let d = 0; box && d < 4; d++, box = box.parentElement) {
                      // Stay inside this field.
                      //
                      // A four-parent walk reaches the <form>, and querying
                      // buttons there returns every field's toggle in
                      // document order — so a combobox with no button of its
                      // own would open a DIFFERENT field's list, and the
                      // answer could land in the wrong field. A local test
                      // picked up exactly that. The field boundary is the
                      // point where a second control appears: the combobox
                      // and its hidden value input are two, a third means
                      // this container belongs to more than one question.
                      if (box.tagName === "FORM") break;
                      if (box.querySelectorAll("input, select, textarea").length > 2) break;
                      for (const b of box.querySelectorAll("button")) {
                        if ((b.getAttribute("type") || "").toLowerCase() === "submit") continue;
                        const text = (b.innerText || "").replace(/\s+/g, " ").trim();
                        const discloses =
                          b.hasAttribute("aria-haspopup") || b.hasAttribute("aria-expanded");
                        if (text.length <= 2 || discloses) return b;
                      }
                    }
                    return null;
                  })
                  .catch(() => null);
                const toggle = handle ? handle.asElement() : null;
                if (toggle) {
                  await toggle.click({ force: true, timeout: 3000 }).catch(() => {});
                  offered = await popupOptions(form, node);
                  console.log(
                    `    "${label.slice(0, 28)}" opened by its toggle: ${offered.length} option(s)`,
                  );
                }
              }

              if (offered.length) {
                console.log(
                  `    "${label.slice(0, 28)}" offers ${JSON.stringify(
                    offered.map((o) => o.text).filter(Boolean).slice(0, 8),
                  )}`,
                );
                // Clicking the option element did nothing at all — the run
                // said so outright: clicked "BMS Website" -> did not take.
                // So use the mechanism that already works on this very form
                // for country phone code, and simply give it the right word
                // to type. Reading the list was never about clicking it; it
                // was about learning that this employer says "BMS Website"
                // where the profile says "Company website".
                let hit = bestOption(offered, want, label);
                // A list with one thing in it, and that thing an
                // acknowledgement, is a notice to be acknowledged and not a
                // question: "Note to California residents — Acknowledge".
                // The answer on file for it is a yes or a no, which matches
                // nothing, and a finished application stopped over it.
                // Where the applicant is, from a list of places: the state
                // by name or by its letters, else the country.
                if (!hit && /where are you (currently )?(located|based)|current location|location you (are|reside)/i.test(label)) {
                  const st = String(profile?.state ?? "").trim();
                  const full = STATES[st.toUpperCase()] ?? st;
                  const real = offered.filter((o) => o.text);
                  hit =
                    real.find((o) => full && o.text.trim().toLowerCase() === full.toLowerCase()) ??
                    real.find((o) => full && new RegExp(`\\b${full}\\b`, "i").test(o.text)) ??
                    real.find((o) => st.length === 2 && new RegExp(`\\b${st}\\b`).test(o.text)) ??
                    real.find((o) => /^(united states|usa?|u\.s\.a?\.?)( of america)?$/i.test(o.text.trim())) ??
                    real.find((o) => /\b(united states|u\.s\.|usa)\b/i.test(o.text) && !/outside|not in|non/i.test(o.text)) ??
                    null;
                }
                if (!hit && /highest (level|degree)|level of education|education level/i.test(label)) {
                  const texts = offered.map((o) => o.text).filter(Boolean);
                  const pick = degreeOption(texts, profile?.resume_text ?? "");
                  if (pick) hit = offered.find((o) => o.text === pick) ?? null;
                }
                if (!hit) {
                  const real = offered.filter((o) => o.text);
                  if (real.length === 1 && /^(i\s+)?(acknowledge|acknowledged|understand|understood|agree|accept|confirm)\b/i.test(real[0].text.trim())) {
                    hit = real[0];
                    console.log(`    "${label.slice(0, 28)}" is a notice with one answer; acknowledging it`);
                  }
                }
                // What the chosen option is built from, on the question that
                // keeps selecting nothing. The prompt is shut again by the
                // time anything else looks, so it is described here, open.
                if (hit && /hear about|source/i.test(label)) {
                  const made = await hit.el
                    .evaluate((n) => {
                      const tag = (e) =>
                        [e.tagName, e.getAttribute("data-automation-id"), e.getAttribute("role"),
                         e.getAttribute("aria-checked") ?? e.getAttribute("aria-selected") ?? e.getAttribute("aria-expanded")]
                          .filter((v) => v !== null && v !== "")
                          .join("/");
                      const up = [];
                      for (let e = n.parentElement, d = 0; e && d < 4; d++, e = e.parentElement) up.push(tag(e));
                      return {
                        self: tag(n),
                        up,
                        inside: Array.from(n.querySelectorAll("*")).slice(0, 10).map(tag),
                      };
                    })
                    .catch(() => null);
                  console.log(`    source option anatomy: ${JSON.stringify(made)}`);
                }
                if (hit) {
                  // Click it first.
                  //
                  // Retyping the option's text was a Workday workaround,
                  // where clicking an option does nothing — and on a
                  // react-select it actively breaks: the list offers
                  // "United States +1", and typing that back in matches no
                  // country at all. So try the click, check whether it took,
                  // and only fall back to retyping if it did not.
                  // Workday's option is a row (menuItem) wrapping the thing
                  // that actually selects (promptOption). A forced click on the
                  // row highlights it — aria-selected goes true — and chooses
                  // nothing, which is where Target, Johnson & Johnson and Live
                  // Nation have each stopped a finished application. Click the
                  // inner element, with a real click first.
                  {
                    const inner = await hit.el.$('[data-automation-id="promptOption"]').catch(() => null);
                    const target = inner ?? hit.el;
                    try {
                      await target.click({ timeout: 3000 });
                    } catch {
                      await target.click({ force: true, timeout: 3000 }).catch(() => {});
                    }
                    if (inner) {
                      await page.waitForTimeout(700);
                      if ((await chosenCount()) === 0) {
                        // Highlighted but not taken: Enter takes the highlight.
                        await page.keyboard.press("Enter").catch(() => {});
                        await page.waitForTimeout(700);
                      }
                    }
                  }

                  // Check from the FORM, not through the input.
                  //
                  // A react-select re-renders when a value is chosen, which
                  // detaches the handle this code is holding — so asking the
                  // handle whether it worked answers false on a click that
                  // worked perfectly, and the fallback then retypes and
                  // undoes it. Looking the control up again by selector is
                  // immune to that.
                  // Two signals, because one widget shows its answer and
                  // another does not.
                  //
                  // A react-select writes the chosen text into its own box,
                  // so looking for it there works. An intl-tel-input shows a
                  // flag and a dial code — choosing "United States +1" leaves
                  // no "United States" anywhere to find — and the check
                  // failed on a click that had worked, after which the
                  // fallback retyped and undid it. Every one of these closes
                  // its list when a choice lands, so that is the signal that
                  // holds for both.
                  const needle = hit.text.toLowerCase().slice(0, 12);
                  // Read here rather than borrowed: popupOptions has its own
                  // copy of this and it is not in scope.
                  const controls =
                    (await node.getAttribute("aria-controls").catch(() => null)) ??
                    (await node.getAttribute("aria-owns").catch(() => null));
                  const listId = controls ? String(controls).replace(/["\\]/g, "") : null;

                  const took = await until(
                    async () =>
                      (await form
                        .evaluate(
                          ({ s, t, l }) => {
                            const input = s ? document.querySelector(s) : null;
                            if (input) {
                              let box = input.parentElement;
                              for (let i = 0; i < 5 && box; i++, box = box.parentElement) {
                                if ((box.innerText ?? "").toLowerCase().includes(t)) return true;
                              }
                              if ((input.value ?? "").toLowerCase().includes(t)) return true;
                              if (input.getAttribute("aria-expanded") === "false") return true;
                            }
                            if (l) {
                              const list = document.getElementById(l);
                              if (!list) return true; // the list went away
                              const r = list.getBoundingClientRect();
                              if (r.width === 0 || r.height === 0) return true;
                              if (!list.querySelector('[role=option]')) return true;
                            }
                            return false;
                          },
                          { s: sel, t: needle, l: listId },
                        )
                        .catch(() => false))
                        ? true
                        : null,
                    2000,
                  );

                  // Where the widget keeps a count, the count decides.
                  const counted = await chosenCount();
                  console.log(`    "${label.slice(0, 28)}" after the click: count ${counted}, list ${took ? "closed" : "still open"}`);
                  if (counted !== null ? counted > 0 || took : took) {
                    clickedText = hit.text;
                    console.log(`    "${label.slice(0, 28)}" chose "${hit.text.slice(0, 26)}"`);
                  } else if (hit.text.toLowerCase() !== String(want).trim().toLowerCase()) {
                    console.log(`    "${label.slice(0, 28)}" retyping as "${hit.text.slice(0, 24)}"`);
                    await node.fill("", { timeout: 3000 }).catch(() => {});
                    await node.type(hit.text, { delay: 40 }).catch(() => {});
                    await page.waitForTimeout(1200);
                  }
                }
              } else if (!clickedText) {
                // Say what IS there. This field is answered on five Workday
                // tenants and silent on Johnson & Johnson, and "offered no
                // options" cannot tell a list that did not open from one
                // rendered somewhere this does not look.
                // Greenhouse has 244 options sitting in two listboxes and this
                // found none of them, because it only ever looks at a VISIBLE
                // list. Report what the options and their lists actually look
                // like rather than guessing at the widget a second time.
                const around = await form
                  .evaluate(() => {
                    const boxes = Array.from(document.querySelectorAll("[role=listbox]"));
                    const opts = Array.from(document.querySelectorAll("[role=option]"));
                    const shown = (e) => {
                      const r = e.getBoundingClientRect();
                      const st = getComputedStyle(e);
                      return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
                    };
                    return {
                      listboxes: boxes.length,
                      listboxShown: boxes.map(shown),
                      listboxIds: boxes.map((b) => b.id || b.getAttribute("data-testid") || null),
                      options: opts.length,
                      optionShown: opts.slice(0, 3).map(shown),
                      firstOptions: opts.slice(0, 4).map((o) => (o.innerText || "").trim().slice(0, 24)),
                      optionInsideListbox: opts.slice(0, 3).map((o) => !!o.closest("[role=listbox]")),
                      combo: (() => {
                        const c = document.activeElement;
                        return c
                          ? {
                              tag: c.tagName,
                              controls: c.getAttribute("aria-controls"),
                              owns: c.getAttribute("aria-owns"),
                              expanded: c.getAttribute("aria-expanded"),
                            }
                          : null;
                      })(),
                    };
                  })
                  .catch(() => null);
                console.log(
                  `    "${label.slice(0, 28)}" offered no options after typing — page has ` +
                    `${JSON.stringify(around)}`,
                );
              }
              // Did the click settle it? If so, stop here.
              //
              // ArrowDown and Enter at a multiselect that has just taken a
              // value picks a SECOND one or clears the first, so this code
              // was faithfully undoing its own successful click: the option
              // list was read correctly, "BMS Website" was clicked, and the
              // keystrokes below threw it away before anything could see it.
              let settled = false;
              if (clickedText) {
                const n = await chosenCount();
                const shows = await node
                  .evaluate((nd, t) => {
                    const box =
                      nd.closest('[data-automation-id="multiselectInputContainer"]') ??
                      nd.parentElement;
                    const scope = box?.parentElement ?? box;
                    return (scope?.innerText ?? "").toLowerCase().includes(String(t).toLowerCase());
                  }, clickedText)
                  .catch(() => false);
                // Where the widget counts its own selections, the count is the
                // answer. "Shows the text" was also true while the option list
                // itself was still open under the box — Xylem's source read
                // "took" with 0 items selected, and nothing further was tried.
                // Or the box itself now reads what was clicked. SuccessFactors
                // writes the choice into the box and nowhere around it, so a
                // click that had worked was judged not to have, and the two
                // keystrokes below then moved it on to the next line of the
                // list: United States became Afghanistan, No became Yes, and
                // "I am not a protected veteran" became the line under it.
                const holds = await ((await freshEl()) ?? node).inputValue().catch(() => "");
                const flatOf = (t) => String(t).toLowerCase().replace(/\s+/g, " ").trim();
                const reads = !!holds && (flatOf(holds) === flatOf(clickedText) || flatOf(clickedText).startsWith(flatOf(holds)) || flatOf(holds).startsWith(flatOf(clickedText)));
                settled = n !== null ? n > 0 : shows || reads;
                console.log(
                  `    "${label.slice(0, 28)}" clicked "${clickedText.slice(0, 24)}" -> ` +
                    `${settled ? "took" : "did not take"}`,
                );
              }

              // A click that selected nothing may have opened a folder.
              //
              // Workday's "how did you hear about us" is often two levels: a
              // category, then the sources inside it. Choosing the category
              // selects nothing and shows the second list.
              if (clickedText && !settled && (await chosenCount()) === 0) {
                const sub = await popupOptions(form, (await freshEl()) ?? node);
                const names = sub.map((o) => o.text).filter(Boolean);
                const changed = names.join("|") !== offered.map((o) => o.text).filter(Boolean).join("|");
                if (sub.length) {
                  const aboutSource = /hear about|learn about|find (out )?about|source|referr/i.test(label);
                  const inner = aboutSource
                    ? chooseSource(sub, want, label)
                    : (changed ? bestOption(sub, want, label) ?? sub[0] : bestOption(sub, want, label)) ?? null;
                  if (inner) {
                    console.log(
                      `    "${label.slice(0, 28)}" ${changed ? "opened a second list" : "still shows its list"} ` +
                        `${JSON.stringify(names.slice(0, 8))}; choosing "${inner.text.slice(0, 30)}"`,
                    );
                    try {
                      await inner.el.click({ timeout: 3000 });
                    } catch {
                      await inner.el.click({ force: true, timeout: 3000 }).catch(() => {});
                    }
                    await page.waitForTimeout(900);
                    settled = ((await chosenCount()) ?? 0) > 0;
                    if (settled) clickedText = inner.text;
                  }
                }
              }

              // Re-read between keystrokes too: the list rendering is itself
              // a re-render, so the handle typed into may already be gone.
              if (!settled) {
                const t1 = (await freshEl()) ?? node;
                await t1.press("ArrowDown").catch(() => {});
                await page.waitForTimeout(300);
                const t2 = (await freshEl()) ?? t1;
                await t2.press("Enter").catch(() => {});
                await page.waitForTimeout(700);
              }

              // Did anything get chosen? The input still reading back exactly
              // what was typed means the list never narrowed to something
              // Enter could accept, so try once more from the highlighted
              // item rather than leaving a field that looks filled and is not.
              // The widget says how many it has, and that is the only honest
              // signal. These are Workday multiselects: the search box clears
              // when a choice lands, so an empty box means answered and text
              // left sitting in one means the opposite — the reverse of what
              // this code assumed for several runs.
              let chosen = settled ? ((await chosenCount()) ?? 1) : await chosenCount();

              // Text still sitting in the box is the signal, and it is the
              // one that is always available. The count comes from a
              // container this element cannot always reach at this moment —
              // it read null here while the completeness check read
              // "0 items selected" from the same field seconds later, so the
              // fallback below never fired.
              const stillTyped = String(await node.inputValue().catch(() => "")).trim().length > 0;

              // Nothing chosen means the typed term matched nothing in the
              // list — "Company website" is not how every employer words that
              // option. Clear it and take whatever the list offers first,
              // which is an answer rather than a blocked application.
              // Not for a source question: "whatever the list offers first"
              // there can be an agency or a referral nobody made.
              if (
                !settled &&
                (chosen === 0 || (chosen === null && stillTyped)) &&
                !/hear about|learn about|find (out )?about|source|referr/i.test(label)
              ) {
                // Clicked first. ArrowDown on an empty box that does not have
                // focus opens nothing, which is why the last attempt cleared
                // the field and still chose nothing: the box went empty, the
                // widget stayed shut, and "0 items selected" stayed true.
                const f1 = (await freshEl()) ?? node;
                await f1.fill("", { timeout: 3000 }).catch(() => {});
                await f1.click({ force: true, timeout: 4000 }).catch(() => {});
                await page.waitForTimeout(700);
                const f2 = (await freshEl()) ?? f1;
                await f2.press("ArrowDown").catch(() => {});
                await page.waitForTimeout(500);
                const f3 = (await freshEl()) ?? f2;
                await f3.press("Enter").catch(() => {});
                await page.waitForTimeout(800);
                chosen = await chosenCount();

                // Still nothing: some of these only open from the arrow
                // beside the box rather than from the box itself.
                if (chosen === 0) {
                  const opener = await node
                    .evaluateHandle((n) => {
                      const box = n.closest('[data-automation-id="multiselectInputContainer"]');
                      return box?.querySelector("button, [role=button], svg")?.closest("button, [role=button]") ?? null;
                    })
                    .catch(() => null);
                  const openEl = opener?.asElement();
                  if (openEl) {
                    await openEl.click({ force: true, timeout: 4000 }).catch(() => {});
                    await page.waitForTimeout(700);
                    await node.press("ArrowDown").catch(() => {});
                    await page.waitForTimeout(400);
                    await node.press("Enter").catch(() => {});
                    await page.waitForTimeout(800);
                    chosen = await chosenCount();
                  }
                }
              }

              // Whatever list is open now, choose from it.
              //
              // Johnson & Johnson, Live Nation and Xylem each filled more than
              // fifty fields and stopped on this one. Their source question is
              // two levels deep: "Company Web Site" is a heading, and choosing
              // it — by click or by Enter — opens the sources under it and
              // selects nothing. Every path above ends at that second list
              // and walks away from it. So while the widget still holds
              // nothing and a list is showing, take the best match in it, or
              // its first entry, up to two levels down.
              for (let depth = 0; depth < 2 && chosen === 0; depth++) {
                const sub = await popupOptions(form, (await freshEl()) ?? node);
                if (!sub.length) break;
                const inner = /hear about|learn about|find (out )?about|source|referr/i.test(label)
                  ? chooseSource(sub, want, label)
                  : bestOption(sub, want, label) ?? sub[0];
                if (!inner) break;
                console.log(
                  `    "${label.slice(0, 28)}" second list ` +
                    `${JSON.stringify(sub.map((o) => o.text).filter(Boolean).slice(0, 8))}; choosing "${String(inner.text).slice(0, 30)}"`,
                );
                try {
                  await inner.el.click({ timeout: 3000 });
                } catch {
                  await inner.el.click({ force: true, timeout: 3000 }).catch(() => {});
                }
                await page.waitForTimeout(1000);
                chosen = await chosenCount();
              }

              // Still nothing on a source question: say what the open prompt is
              // made of. Four employers stop here and the option list alone
              // has not explained why choosing from it selects nothing.
              if (!chosen && /hear about|source/i.test(label)) {
                const anatomy = await form
                  .evaluate(() => {
                    const shown = (e) => {
                      const r = e.getBoundingClientRect();
                      return r.width > 0 && r.height > 0;
                    };
                    const pop = Array.from(
                      document.querySelectorAll('[data-automation-id*="popup" i], [data-automation-id*="prompt" i], [role=listbox], [role=dialog]'),
                    ).filter(shown);
                    return pop.slice(0, 3).map((p) => ({
                      id: p.getAttribute("data-automation-id"),
                      role: p.getAttribute("role"),
                      items: Array.from(p.querySelectorAll("[data-automation-id], [role=option], [role=radio], [role=checkbox], input"))
                        .filter(shown)
                        .slice(0, 10)
                        .map((n) =>
                          [n.tagName, n.getAttribute("data-automation-id"), n.getAttribute("role"), n.getAttribute("type"),
                           n.getAttribute("aria-checked") ?? n.getAttribute("aria-selected"),
                           (n.innerText || n.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 24)]
                            .filter((v) => v !== null && v !== "")
                            .join("/"),
                        ),
                    }));
                  })
                  .catch(() => null);
                console.log(`    source prompt anatomy: ${JSON.stringify(anatomy)}`);
              }

              let after = await node.inputValue().catch(() => "");
              console.log(
                `    combo "${label.slice(0, 34)}" wanted ${shownWant(want)} -> ` +
                  `${chosen === null ? (after ? `"${after.slice(0, 30)}"` : "empty") : `${chosen} selected`}`,
              );
              // A list that takes the wrong line is worse than one that takes
              // none. Coty's veteran list was asked for "I am not a protected
              // veteran" and came to rest on "I identify as one or more of
              // the…" — the opposite, on a question about the owner. Where a
              // question of that kind holds anything but the answer given, it
              // is emptied, and the application is not sent until it is right.
              if (after && has(label, "race", "ethnic", "gender", "veteran", "disab", "hispanic", "latino") && !/veteran[^?]{0,40}\b(agency|organi[sz]ation|representative|program)\b/i.test(label)) {
                const flat = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
                const a = flat(after);
                const w = flat(want);
                // "I am neither a protected nor a non-protected veteran" is
                // "I am not a protected veteran" in another list's words: a
                // plain denial on both sides, and not one that identifies as
                // anything.
                const denies = (t) => /\b(not|neither)\b/.test(t) && !/\bidentify as\b/.test(t);
                const same = a === w || a.startsWith(w.slice(0, 14)) || w.startsWith(a.slice(0, 14)) || (/veteran/i.test(label) && denies(a) && denies(w));
                if (!same) {
                  await node.click({ timeout: 2000 }).catch(() => {});
                  await node.fill("", { timeout: 3000 }).catch(() => {});
                  await page.keyboard.press("Escape").catch(() => {});
                  after = await node.inputValue().catch(() => "");
                  wrongHeld.push(label.replace(/\s+\d+:_input.*$/, "").slice(0, 50));
                  console.log(`    that is not the answer on file; the box was ${after ? "not emptied" : "emptied"} and the application will wait`);
                }
              }
              filled++;
              continue;
            }

            if (await fillField(el, want, label)) filled++;
            continue;
          }

          // Nothing on file. For an open-ended question — "why do you want to
          // work at Target and why would you be a good fit for this role" —
          // write one from the resume and the posting. These are the
          // questions that otherwise stall an application, and asking a human
          // to fill them in is the thing this system exists to avoid.
          const maxLen = Number(await el.getAttribute("maxlength").catch(() => null)) || null;
          const looksOpenEnded = tag === "TEXTAREA" || (maxLen && maxLen >= 200);

          if (looksOpenEnded) {
            // The model is the better writer where it is available, and it is
            // not always available: the key can be absent and the daily quota
            // runs out. The whole block used to be gated on the key existing,
            // which meant that without one the model-free writer — the thing
            // built so this works at zero cost — never ran at all, and every
            // open-ended question stopped a finished application.
            // A box for a cover letter gets a cover letter, not an answer
            // to the two words on its label.
            if (isCoverLetter(label)) {
              const letter = await coverLetterFor(job, profile);
              if (letter && (await fillField(el, maxLen ? letter.slice(0, maxLen) : letter, label))) {
                filled++;
                continue;
              }
            }
            // A box for one fact (a link, a name, a date) is never written by
            // the model: it would only write prose into it (answers.mjs).
            const oneFact = oneFactBox(label);
            if (oneFact) used("box for one fact, never written by the model");
            // "If yes, please explain", not required: it follows a question
            // whose answer it explains, and an explanation nobody gave is
            // not written for them. Left empty, and the model not asked.
            if (/^\s*(if (yes|so|applicable|you answered yes|you selected yes)|if any)\b/i.test(label) && (await el.getAttribute("required").catch(() => null)) === null && (await el.getAttribute("aria-required").catch(() => null)) !== "true") {
              used("follow-up box left empty, not written by the model");
              continue;
            }
            if (process.env.GEMINI_API_KEY && !oneFact) askedNoting(label);
            const written = process.env.GEMINI_API_KEY && !oneFact
              ? await (used("model asked for an answer"), generateAnswer)({
                  question: label,
                  job,
                  resume: profile?.resume_text,
                  profile,
                  apiKey: process.env.GEMINI_API_KEY,
                  maxLength: maxLen,
                }).catch(() => null)
              : null;

            // The model answers these well and has a daily quota that runs
            // out, after which every open-ended question stops an otherwise
            // finished application. So when it cannot answer, write one from
            // the resume and the posting instead of leaving the box empty.
            const fallback = written?.answer
              ? null
              : composeAnswer({
                  question: label,
                  job,
                  resume: job.tailored_resume || profile.resume_text,
                  profile,
                  maxLength: maxLen,
                });
            if (fallback) {
              console.log(`    wrote an answer for "${label.slice(0, 30)}" without the model`);
            }

            // Checked before it is typed (answerpath.mjs writtenSound): its
            // length, no figure the resume and the posting do not hold, no
            // commitment, nothing only the person discloses. The model's
            // refused, the one composed from the resume in its place.
            let answer = written?.answer ?? fallback;
            const checkOf = { resume: job.tailored_resume || profile.resume_text, job, maxLength: maxLen };
            if (answer && !writtenSound(answer, checkOf)) {
              used("written answer refused by the check before typing");
              const alt = written?.answer ? composeAnswer({ question: label, job, resume: job.tailored_resume || profile.resume_text, profile, maxLength: maxLen }) : null;
              answer = alt && writtenSound(alt, checkOf) ? alt : null;
            }
            if (answer) {
              if (await fillField(el, answer, label)) filled++;

              // Save ONLY what is safe to reuse. An employer-specific answer
              // reused elsewhere submits praise for Target to a bank — one
              // wrong paragraph like that is worse than a hundred blank
              // fields, because a human reads it and it is unmistakable.
              // The composed one names this employer and this posting's
              // requirements, so it is never reusable.
              if (written?.cacheable && answer === written.answer) {
                await saveGeneratedAnswer(label, written.answer, tag === "TEXTAREA" ? "longtext" : "text");
              }
              continue;
            }
          }

          skips.no_answer++;
          // Which required field had no answer, by name.
          //
          // Three fields have blocked Greenhouse for four rounds and the
          // counts cannot say whether the fill loop reached them and found
          // nothing to say, or never reached them at all. Those need
          // opposite fixes and guessing between them has cost two rounds.
          if (unanswered.length < 6 && (await el.getAttribute("required")) !== null) {
            unanswered.push(String(label).slice(0, 44));
          }
          if (tag === "TEXTAREA") {
            // Not a question a person can answer once and reuse.
            //
            // "Block's purpose is economic empowerment, what does that mean
            // to you" belongs to one employer. Ninety-one of these had piled
            // up on the answers page, and the owner's reaction was the
            // diagnosis: they could not say what the role or company even
            // was. Nor could the table — it stores the question and not the
            // posting. And an answer written for Block and reused at a bank
            // is the one failure here that a human reads and cannot miss.
            //
            // So these are written per application, never banked. If the
            // writer could not manage one, that is a gap in the writer and
            // the run says so rather than quietly making it somebody's
            // homework.
            console.log(`    no answer written for the open question "${label.slice(0, 40)}"`);
          } else if (
            (await el.getAttribute("required")) !== null ||
            (await el.getAttribute("aria-required")) === "true"
          ) {
            unknown.push({ question: label.slice(0, 200), type: "text" });
          }
        } catch { /* one bad field must not end the application */ }
      }
      if (pageLists.length) {
        const chosen = await answerManyFromResume(pageLists.map((d) => ({ question: d.label, options: d.offered })), profile, job).catch(() => pageLists.map(() => null));
        for (let i = 0; i < pageLists.length; i++) {
          const d = pageLists[i];
          try {
            const ok = chosen[i] ? await d.el.selectOption({ label: String(chosen[i]) }).then(() => true).catch(() => false) : false;
            if (ok) {
              filled++;
              used(chosen.sources?.[i] === "model" ? Q_MODEL : chosen.sources?.[i] === "kept" ? Q_SAVED : Q_RULES);
              console.log(`    select "${d.label.slice(0, 28)}" -> "${String(chosen[i]).slice(0, 28)}"`);
            } else unknown.push({ question: d.label.slice(0, 200), type: "select", options: d.offered });
          } catch {
            unknown.push({ question: d.label.slice(0, 200), type: "select", options: d.offered });
          }
        }
      }

      // Answering reveals more questions.
      //
      // This questionnaire grows as it is filled: two debarment questions
      // appeared in the rejection list only once the ones above them had
      // been answered. A single pass answers what was on screen when it
      // started and never sees the rest, so the portal keeps refusing over
      // questions that were not there to answer.
      for (let round = 0; round < 4; round++) {
        const before = filled;
        // Workday's button-dropdowns, which are not inputs and so were never
        // walked above. A run reported three of them rejected on one form while
        // the completeness check said nothing was missing.
        // Unanswered ones first, and no low cap.
      //
      // This used to take the first twelve listboxes on the screen and
      // filter the answered ones out afterwards. On a questionnaire with
      // more than twelve questions the ones at the bottom were never
      // examined at all — which is why the debarment questions went
      // unanswered through three passes while a rule for them sat ready.
      // Let a long questionnaire render all the way down before reading it.
      await form
        .evaluate(() => window.scrollTo(0, document.body.scrollHeight))
        .catch(() => {});
      await page.waitForTimeout(600);

      const pickers = [];
      for (const b of (
        await form.$$('button[aria-haspopup="listbox"], [role=button][aria-haspopup="listbox"], div[role=combobox][aria-haspopup="listbox"], [role=listbox]').catch(() => [])
      ).slice(0, 60)) {
        if (!(await b.isVisible().catch(() => false))) continue;
        const shown = ((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
        // Unanswered is empty, or a prompt to choose in any of its dresses:
        // "Select One", "–Select–", "Please select…", "Choose an option".
        if (shown && !/^[-–—\s]*(please )?(select|choose)( one| an option| \.\.\.|…)?[-–—\s]*$/i.test(shown)) continue;
        pickers.push(b);
      }

      if (pickers.length) {
        console.log(`    round ${round + 1}: ${pickers.length} unanswered picker(s) on screen`);
      }

      // List questions nothing on file settles and a model may choose: put
      // to it together once the screen has been read, one call for them
      // all (answerManyFromResume), not one call each.
      const deferred = [];
      for (const btn of pickers.slice(0, 30)) {
          try {
            const read = String((await btn.evaluate(readLabel).catch(() => "")) || "");
            // The question once, where the label as read carries it twice
            // (formkit.mjs) and has no answer as it stands: then the single
            // copy is the question, for the answer and for the list's lines.
            const once = questionOf(read);
            const label = once !== read && answerQuestion(read, profile) == null && fieldValue(read, profile) == null && (answerQuestion(once, profile) != null || fieldValue(once, profile) != null) ? once : read;
            const autoId =
              (await btn.getAttribute("data-automation-id").catch(() => null)) ??
              (await btn.getAttribute("id").catch(() => null));
            if (!label && !autoId) continue;
            // Workday's labels round-trip through the surrounding text and come
            // back as noise — the state dropdown read "state state select one
            // required countryr". Its id, address--countryRegion, says plainly
            // what it is, so use that when the words do not.
            // The id FIRST. Workday's label for the state box came back as
            // "state state select one required countryr", and the lookup that
            // reads labels answered it with the street address.
            const fromRules =
              answerFromWidgetId(autoId, profile) ??
              answerQuestion(label, profile) ??
              fieldValue(label, profile);
            const fromSaved = fromRules == null ? lookupSaved(label) : null;
            const want = fromRules ?? fromSaved ?? lastResort(label, profile, job);
            const how = { profile, job, from: fromRules != null ? "rules" : fromSaved != null ? (savedByModel(label) ? "generated" : "confirmed") : want != null ? "assumed" : null };
            let picked = await pickFromListbox(page, form, btn, want, label, how);

            // Nothing on file, but the resume may well say it: "B.S., Rutgers
            // University" answers "what is your highest level of education"
            // without anyone being asked to retype it into a settings field.
            const offered = Array.isArray(picked?.offered) ? picked.offered : [];
            // A list of Yes and No is a yes/no question, whether or not the
            // wording that reached us still ends in a question mark: long
            // ones are cut short, and the rules for them were declining to
            // answer what looked like a statement.
            if (picked !== true && offered.length === 2 && offered.every((o) => /^(yes|no)$/i.test(String(o).trim())) && !NEVER_MODEL.has(topicOf(label))) {
              const plain = defaultYesNo(`${label} ?`, profile);
              if (plain) { how.from = "assumed"; picked = await pickFromListbox(page, form, btn, plain, label); }
            }
            if (picked !== true && offered.length) {
              // Only the person can say: never put to the model (options.mjs).
              const route = chooseKnown({ question: label, options: offered, profile, posting: job, facts: { degree: highestDegree(profile?.resume_text ?? "") }, know: knowCtx(profile) }).route;
              if (route !== "person") { deferred.push({ btn, label, autoId, offered }); continue; }
            }

            if (picked === true) {
              filled++;
              used(how.from === "confirmed" || how.from === "generated" ? Q_SAVED : Q_RULES);
            } else {
              unknown.push({
                question: (label || String(autoId)).slice(0, 200),
                type: "select",
                options: offered.length
                  ? offered
                  : Array.isArray(picked?.offered)
                    ? picked.offered
                    : [],
              });
            }
          } catch {
            /* one widget must not end the application */
          }
        }
        if (deferred.length) {
          const chosen = await answerManyFromResume(deferred.map((d) => ({ question: d.label, options: d.offered })), profile, job).catch(() => deferred.map(() => null));
          for (let i = 0; i < deferred.length; i++) {
            const d = deferred[i];
            try {
              let picked = false;
              if (chosen[i]) {
                picked = await pickFromListbox(page, form, d.btn, chosen[i], d.label);
                if (picked === true) await saveGeneratedAnswer(d.label, chosen[i], "select");
              }
              if (picked === true) { filled++; used(chosen.sources?.[i] === "model" ? Q_MODEL : chosen.sources?.[i] === "kept" ? Q_SAVED : Q_RULES); }
              else unknown.push({ question: (d.label || String(d.autoId)).slice(0, 200), type: "select", options: d.offered });
            } catch {
              /* one widget must not end the application */
            }
          }
        }

        // Workday's Yes/No groups, which are not inputs either.
        //
        // The portal rejected "previousWorker--candidateIsPreviousWorker" on
        // every pass while the field walk reported its four invisible fields as
        // three unnamed text boxes and an SMS opt-in. By elimination that group
        // has no <input> in it at all: it is divs with role="radio", which
        // nothing here has ever looked at.
        for (const group of (
          await form.$$('[role=radiogroup], [data-automation-id*="radio" i]').catch(() => [])
        ).slice(0, 12)) {
          try {
            if (!(await group.isVisible().catch(() => false))) continue;
            const buttons = await group.$$("[role=radio]").catch(() => []);
            if (!buttons.length) continue;

            let answered = false;
            for (const b of buttons) {
              if ((await b.getAttribute("aria-checked").catch(() => null)) === "true") answered = true;
            }
            if (answered) continue;

            const gid =
              (await group.getAttribute("data-automation-id").catch(() => null)) ??
              (await group.getAttribute("id").catch(() => null));
            const label = String((await group.evaluate(readLabel).catch(() => "")) || "");
            const ruled =
              answerQuestion(label, profile) ??
              (/previousworker|previouslyworked|formeremployee|rehire/i.test(String(gid ?? ""))
                ? previousWorker(profile, label)
                : null);
            const savedHere = ruled == null ? lookupSaved(label) : null;
            const want =
              ruled ??
              savedHere ??
              lastResort(label, profile, job) ??
              // A yes/no group is a question whatever its wording: Oracle's
              // read "work a flexible schedule" and "travel domestically",
              // with no question mark for the rules to recognise.
              (label && label.trim().split(/\s+/).length >= 2 ? defaultYesNo(`${label} ?`, profile) : null);

            // The group's own lines, read for what each means (options.mjs):
            // "Yes, I am authorized to work in Canada" is not the United
            // States' Yes, whichever line comes first.
            const lines = [];
            for (const b of buttons) lines.push(((await b.innerText().catch(() => "")) || (await b.getAttribute("aria-label").catch(() => "")) || "").replace(/\s+/g, " ").trim());
            const wantFrom = want == null ? null : ruled != null ? "rules" : savedHere != null ? (savedByModel(label) ? "generated" : "confirmed") : "rules";
            const read = lines.filter(Boolean).length >= 2
              ? chooseKnown({ question: label, options: lines, profile, posting: job, want, wantFrom, know: knowCtx(profile) })
              : null;
            if (read && !read.pick && ((wantFrom === "generated") || (["compound", "workauth", "sponsorship", "citizenship"].includes(topicOf(label)) && read.route === "person"))) {
              console.log(`    yes/no "${(label || gid || "?").slice(0, 34)}": the record does not settle it against these lines (${read.rule})`);
              unknown.push({ question: String(label || gid).slice(0, 200), type: "text", options: lines.filter(Boolean) });
              continue;
            }
            if (!want && !read?.pick) {
              console.log(`    yes/no "${(label || gid || "?").slice(0, 34)}" has no answer on file`);
              unknown.push({ question: String(label || gid).slice(0, 200), type: "text" });
              continue;
            }

            const target = String(read?.pick ?? want).trim().toLowerCase();
            for (const b of buttons) {
              const t = ((await b.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
              const aria = (await b.getAttribute("aria-label").catch(() => "")) || "";
              if (read?.pick ? t.toLowerCase() !== target && aria.trim().toLowerCase() !== target : !`${t} ${aria}`.trim().toLowerCase().startsWith(target)) continue;
              await b.click({ force: true, timeout: 4000 }).catch(() => {});
              await page.waitForTimeout(300);
              const took = (await b.getAttribute("aria-checked").catch(() => null)) === "true";
              console.log(
                `    yes/no "${String(label || gid || "?").slice(0, 30)}" -> "${target}"` +
                  `${took ? "" : " (did not take)"}`,
              );
              if (took) { filled++; used(read?.route === "saved" ? Q_SAVED : Q_RULES); }
              break;
            }
          } catch {
            /* one widget must not end the application */
          }
        }

        // Ashby's Yes/No questions: two plain buttons under the question's
        // title, the answer kept in a hidden tick box beside them. Nothing
        // here looked at them, so a required one stopped a form with the
        // rest filled ("Missing entry for required field: Do you have
        // experience …", 29 Nov). Answered from the same chain as any yes/no
        // group; with no answer on file, set out as the person's question.
        for (const entry of (await form.$$(".ashby-application-form-field-entry").catch(() => [])).slice(0, 40)) {
          try {
            const pair = await entry
              .evaluate((n) => {
                const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
                const bs = Array.from(n.querySelectorAll("button")).filter(shown);
                const words = bs.map((b) => (b.innerText || "").replace(/\s+/g, " ").trim());
                if (bs.length !== 2 || !/^yes$/i.test(words[0]) || !/^no$/i.test(words[1])) return null;
                const on = (b) => b.getAttribute("aria-pressed") === "true" || /(^|[_\s-])(active|selected|checked)/i.test(String(b.className || ""));
                const title = (n.querySelector(".ashby-application-form-question-title, label")?.innerText ?? "").replace(/\s+/g, " ").replace(/\*\s*$/, "").trim();
                return { title: title.slice(0, 240), answered: bs.some(on) };
              })
              .catch(() => null);
            if (!pair || pair.answered || !pair.title) continue;
            const label = pair.title;
            const ruled = answerQuestion(label, profile);
            const savedHere = ruled == null ? lookupSaved(label) : null;
            // As the yes/no groups above: the rules, a saved answer, the last
            // resort, then defaultYesNo for a question in two words or more.
            const want = ruled ?? savedHere ?? lastResort(label, profile, job) ?? (label.split(/\s+/).length >= 2 ? defaultYesNo(`${label} ?`, profile) : null);
            const wantFrom = want == null ? null : ruled != null ? "rules" : savedHere != null ? (savedByModel(label) ? "generated" : "confirmed") : "rules";
            const read = chooseKnown({ question: label, options: ["Yes", "No"], profile, posting: job, want, wantFrom, know: knowCtx(profile) });
            if (read && !read.pick && (wantFrom === "generated" || (["compound", "workauth", "sponsorship", "citizenship"].includes(topicOf(label)) && read.route === "person"))) {
              console.log(`    yes/no buttons "${label.slice(0, 34)}": the record does not settle it (${read.rule})`);
              unknown.push({ question: label.slice(0, 200), type: "text", options: ["Yes", "No"] });
              continue;
            }
            // "Yes, I am" is a yes; "Not applicable" is neither.
            const said = String(read?.pick ?? want ?? "").trim().toLowerCase();
            const target = /^yes\b/.test(said) ? "yes" : /^no\b/.test(said) ? "no" : said;
            if (target !== "yes" && target !== "no") {
              console.log(`    yes/no buttons "${label.slice(0, 34)}" has no answer on file`);
              unknown.push({ question: label.slice(0, 200), type: "text", options: ["Yes", "No"] });
              continue;
            }
            let button = null;
            for (const b of await entry.$$("button").catch(() => [])) {
              if (((await b.innerText().catch(() => "")) || "").trim().toLowerCase() === target) { button = b; break; }
            }
            if (!button) continue;
            await button.click({ timeout: 4000 }).catch(() => button.click({ force: true, timeout: 4000 }).catch(() => {}));
            await page.waitForTimeout(250);
            const took = await button
              .evaluate((b) => b.getAttribute("aria-pressed") === "true" || /(^|[_\s-])(active|selected|checked)/i.test(String(b.className || "")))
              .catch(() => false);
            console.log(`    yes/no buttons "${label.slice(0, 30)}" -> "${target}"${took ? "" : " (did not take)"}`);
            if (took) { filled++; used(read?.route === "saved" ? Q_SAVED : Q_RULES); }
          } catch {
            /* one widget must not end the application */
          }
        }

        // Nothing new was answered, so nothing new will be. Re-scanning a
        // screen that has already given up everything it has costs a minute
        // of a job's budget and changes nothing.
        if (filled === before) break;
        await page.waitForTimeout(1200);
      }

      // submit if we can, otherwise advance
      const submit = await findSubmit(page, form);
      if (submit) break;

      // Advancing is the NORMAL path on a Workday application, not a
      // fallback. "My Information" is page one of five and its button says
      // "Save and Continue"; there is no Submit until the review screen. The
      // old two-selector lookup with a swallowed click could neither find
      // that button reliably nor say when its click had failed, so six
      // identical passes over page one came back as "no submit button".
      // Oracle's address section is on its first screen and is drawn late;
      // it has to be filled before that screen is left, not at the end.
      if (/\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "")) {
        filled += await oracleAddress(page, form, profile);
        filled += await oraclePills(page, form, profile, job, lookupSaved);
        filled += await oracleSelfId(page, form, profile, lookupSaved);
      }
      const moved = await advanceStep(page, form, step + 1, job);
      if (moved.ok) await page.waitForTimeout(2500);
      if (moved.rejected?.length) {
        blockedBy = moved.rejected
          // An item of the error list says which field in its own words
          // ("Error-<label>"); its label is often empty and its id says nothing.
          .map((r) => (r.id === "errorHeading" && r.shows ? r.shows : /^error\s*[-:]/i.test(r.shows ?? "") ? r.shows : r.label || r.id || r.shows))
          .filter(Boolean)
          .slice(0, 4);
      }
      refusedHere = moved.ok ? [] : moved.rejected?.length ? moved.rejected : refusedHere;

      if (moved.ok) {
        retries = 0;
        settles = 0;
        continue;
      }

      // The refusal is itself a reveal.
      //
      // BMS renders its debarment and non-compete questions only once Save
      // and Continue has been refused once — they are not on the screen to
      // be answered before that, which is why they appeared in the rejection
      // list having never appeared in the question scan. So look at this
      // screen again rather than giving up on it, as long as the last look
      // actually answered something.
      // The same refusal twice is not a reveal. Booz Allen returned "Enter a
      // postal code in the correct format" three times running while this
      // dutifully refilled the screen and asked again.
      // A click that changed nothing and named nothing, on a screen where
      // nothing was found to answer, is more often a screen that had not
      // finished drawing than one that refused: three applications at one
      // employer stopped at step three with no question read, while a fourth
      // on the same portal found seven there. Say what is on the screen,
      // give it a moment, and look once more before calling it a dead end.
      if (!(moved.rejected ?? []).length && settles < 1) {
        settles++;
        const seen = await form
          .evaluate(() => {
            const text = (sel) => Array.from(document.querySelectorAll(sel)).map((n) => (n.innerText || "").replace(/\s+/g, " ").trim()).filter(Boolean);
            const shown = (sel) => Array.from(document.querySelectorAll(sel)).filter((n) => n.offsetParent !== null).length;
            return {
              step: text('[data-automation-id="progressBarActiveStep"]').map((t) => t.slice(0, 50))[0] ?? null,
              headings: text("h2, h3").slice(0, 5).map((t) => t.slice(0, 50)),
              // A form's own error is said; anything else in an alert (a chat
              // greeting naming the board, a banner) is only counted: the log
              // is public, and the nets know an employer's name, not a board's.
              alerts: text('[role=alert], [data-automation-id="errorBanner"], [data-automation-id*="errorMessage" i]').slice(0, 4).map((t) => (/\b(error|required|invalid|must|please (enter|select|provide|complete|answer)|is missing|cannot be|not valid)\b/i.test(t) ? t.slice(0, 140) : "[a notice]")),
              pickers: shown('button[aria-haspopup="listbox"]'),
              boxes: shown("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea"),
              ticks: shown("input[type=checkbox], [role=checkbox]"),
              radios: shown("input[type=radio], [role=radio]"),
              busy: shown('[data-automation-id="loadingSpinner"], [aria-busy="true"]'),
            };
          })
          .catch(() => null);
        console.log(`    step ${step + 1}: nothing moved and nothing was named; the screen holds ${JSON.stringify(seen)}; looking again`);
        await page.waitForTimeout(4500);
        step--;
        continue;
      }

      const why = JSON.stringify(moved.rejected ?? []);
      if (why === lastRefusal) {
        console.log(`    step ${step + 1}: refused for the same reason again, so not retrying`);
        break;
      }
      lastRefusal = why;

      if (filled > filledAtStart && retries < 2) {
        retries++;
        console.log(
          `    step ${step + 1}: the refusal revealed more; answering again (try ${retries + 1})`,
        );
        step--;
        continue;
      }
      break;
    }

    // One line per job, enough to tell the three failure modes apart without
    // another round trip.
    console.log(
      `    form: ${form.url().slice(0, 70)} | filled ${filled} | ` +
        `skipped ${JSON.stringify(skips)} | ${resumeNote}`,
    );
    if (seenLabels.length) console.log(`    labels: ${JSON.stringify(seenLabels)}`);
    if (unlabelled.length) console.log(`    unlabelled: ${JSON.stringify(unlabelled)}`);
    if (hidden.length) console.log(`    skipped as invisible: ${JSON.stringify(hidden)}`);
    if (unanswered.length) console.log(`    required but no answer: ${JSON.stringify(unanswered)}`);

    if (unknown.length) await recordUnknowns(unknown);

    // Oracle draws its address boxes after the country is chosen, which is
    // after the pass above has already looked at the page.
    if (/\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "")) {
      filled += await oracleAddress(page, form, profile);
      filled += await oraclePills(page, form, profile, job, lookupSaved);
      filled += await oracleSelfId(page, form, profile, lookupSaved);
      await oracleOpenItems(form);
      await oracleProbe(form, "filled, before submit");
    }

    // Self-identification asked as a set of boxes. Entered only from what
    // the owner has saved; otherwise the set's own way of declining is
    // ticked; where it offers none, it is left and the form says so.
    if (!/myworkdayjobs\.com|myworkdaysite\.com|oraclecloud\.com|greenhouse\.io/i.test(hostOf(page.url()) ?? "")) {
      filled += await selfIdGroups(form, profile, lookupSaved).catch(() => 0);
      filled += await listsBehindDrawnOnes(form, profile, lookupSaved).catch(() => 0);
      filled += await phoneCodeBoxes(page, form).catch(() => 0);
      filled += await veteranBoxes(page, form, profile, lookupSaved).catch(() => 0);
      filled += await placeGroups(form, profile).catch(() => 0);
    }
    // Where the owner would work from, asked as a search-and-pick box whose
    // list may be towns, states or countries: the narrowest of those that
    // the list has. On every portal but the two with their own handling.
    if (!/myworkdayjobs\.com|myworkdaysite\.com|oraclecloud\.com/i.test(hostOf(page.url()) ?? "")) {
      filled += await workFromBoxes(page, form, profile).catch(() => 0);
    }

    // Is the form actually complete before anything is clicked?
    //
    // An ATS rejects a submission with a required field empty, and the
    // applier had no way to see that: it clicked submit, saw no confirmation
    // page, and called it applied. Three fields were filled on a real Ashby
    // application that way. Checking first turns a silent rejection into a
    // job that says which field it stopped on.
    const missing = [];
    const groups = new Map();

    for (const el of await form.$$("input, select, textarea")) {
      try {
        const type = (await el.getAttribute("type")) || "";
        if (["hidden", "submit", "button", "image", "reset", "file"].includes(type)) continue;
        const required =
          (await el.getAttribute("required")) !== null ||
          (await el.getAttribute("aria-required")) === "true";
        if (!required) continue;
        if (!(await el.isVisible().catch(() => false))) continue;

        // A honeypot marked required would block every submission forever, on
        // a field that must never be filled. Some are marked exactly that way
        // on purpose, to catch anything that resolves the contradiction.
        const hpName = (await el.getAttribute("name")) || "";
        if (/honeypot|bot[-_]?field|leave[-_]?blank/i.test(hpName)) continue;
        const hpLabel = (await el.evaluate(readLabel).catch(() => "")) || "";
        if (/robots? only|do not fill|don'?t fill|leave (this )?(field )?(blank|empty)/i.test(hpLabel)) {
          continue;
        }

        if (type === "radio" || type === "checkbox") {
          // One answer satisfies a whole group, so the group is what counts.
          // "unnamed choice" names nothing. A required group with no name
          // attribute stopped an application and the report could not say
          // which question it was.
          const key =
            (await el.getAttribute("name")) ||
            (await el.evaluate(readLabel).catch(() => "")) ||
            "unnamed choice";
          // Keyed by name, because that is what makes two boxes one question.
          // Reported by what it ASKS, because a name is not a question.
          const prior = groups.get(key);
          const ask =
            prior?.ask ?? (await el.evaluate(readGroupQuestion).catch(() => null))?.ask ?? null;
          // A radio group is answered by any of its buttons, the ones
          // without `required` too: a form marking only "Yes" required was
          // stopped as unanswered with "No" chosen (benchmark, 30 Nov).
          const pickedInGroup =
            type === "radio"
              ? await el
                  .evaluate((n) => {
                    const nm = n.getAttribute("name");
                    if (!nm) return n.checked;
                    return Array.from((n.form ?? document).querySelectorAll("input[type=radio]")).some((r) => r.getAttribute("name") === nm && r.checked);
                  })
                  .catch(() => false)
              : await el.isChecked().catch(() => false);
          groups.set(key, {
            answered: (prior?.answered ?? false) || pickedInGroup,
            ask,
          });
          continue;
        }

        if (String(await el.inputValue().catch(() => "")).trim()) continue;

        // A Workday multiselect keeps its answer beside the box, not in it,
        // and says so: "1 item selected, United States of America". Reading
        // the box alone called an answered field empty and blocked a form
        // that was complete.
        const selectedHere = await el
          .evaluate((node) => {
            const box = node.closest('[data-automation-id="multiselectInputContainer"]');
            if (!box) return null;
            const m = (box.innerText ?? "").match(/(\d+)\s+items?\s+selected/i);
            return m ? Number(m[1]) : null;
          })
          .catch(() => null);
        if (selectedHere !== null && selectedHere > 0) continue;

        // A react-select keeps its answer somewhere else entirely.
        //
        // The visible box is a SEARCH field and stays empty; the chosen
        // value lives in a hidden input beside it and is rendered as text in
        // the wrapper. Reading the box alone called country and location
        // empty on forms where the log had just recorded choosing "United
        // States +1" — the selection worked and the check could not see it.
        const chosenNearby = await el
          .evaluate((node) => {
            let box = node.parentElement;
            for (let d = 0; box && d < 4; d++, box = box.parentElement) {
              const hidden = box.querySelector('input[type=hidden], select');
              if (hidden && String(hidden.value ?? "").trim()) return true;
              // react-select renders the chosen label in its own element.
              if (box.querySelector('[class*="singleValue" i], [class*="multiValue" i]')) return true;
            }
            return false;
          })
          .catch(() => false);
        if (chosenNearby) continue;

        // A search-and-pick box that draws what was picked beside itself and
        // keeps its own text empty. What stands in its frame that is not the
        // question, a prompt to choose, or a complaint, is the answer.
        const drawnBeside = await el
          .evaluate((node) => {
            if (node.getAttribute("role") !== "combobox" || node.tagName !== "INPUT") return null;
            let box = node.parentElement;
            for (let d = 0; box && d < 3; d++, box = box.parentElement) {
              if (!box.querySelector("button, svg")) continue;
              if (box.querySelectorAll("input:not([type=hidden])").length > 1) return null;
              let text = (box.innerText ?? "").replace(/\s+/g, " ").trim();
              for (const l of box.querySelectorAll("label, legend")) text = text.replace((l.innerText ?? "").replace(/\s+/g, " ").trim(), "").trim();
              text = text.replace(/^\*+|\*+$/g, "").trim();
              if (!text) return "";
              if (/^(-|–|—)*\s*(please )?(select|choose|search|type)\b.{0,24}$/i.test(text)) return "";
              if (/\b(required|is invalid|must be|error)\b/i.test(text)) return "";
              return text.slice(0, 40);
            }
            return null;
          })
          .catch(() => null);
        if (drawnBeside) continue;
        // Paylocity's pick-one draws its choice beside an empty box (paylocity.mjs).
        if (isPaylocityHost(hostOf(page.url())) && (await paylocityChosen(el))) continue;

        // "unnamed field" names nothing and cannot be acted on. Fall back to
        // whatever the markup does carry before giving up on it.
        const label =
          (await el.evaluate(readLabel)) ||
          (await el.getAttribute("data-automation-id").catch(() => null)) ||
          (await el.getAttribute("name").catch(() => null)) ||
          (await el.getAttribute("id").catch(() => null)) ||
          (await el
            .evaluate((n) => (n.closest("label, fieldset, [class*='field' i]")?.innerText ?? "")
              .replace(/\s+/g, " ").trim().slice(0, 60))
            .catch(() => "")) ||
          type ||
          "unnamed field";

        // Describe what is being rejected, because these two keep being named
        // while the log shows them handled. A Workday prompt clears its search
        // box once a value is chosen, so "empty" can mean answered — and the
        // label appearing twice in a form means one element can be filled
        // while a different one with the same label is not.
        const about = await el
          .evaluate((node) => {
            const near = node.closest("[data-automation-id]");
            const r = node.getBoundingClientRect();
            const st = getComputedStyle(node);
            // What a person would actually operate. Two guesses at these
            // fields were wrong — a native select, then a checkbox — and
            // both guesses were about an element nobody had looked at.
            const wrap = node.closest("div,fieldset,label") ?? node.parentElement;
            const controls = Array.from(
              wrap?.querySelectorAll('select,button,[role=combobox],[role=radio],[role=checkbox],input') ?? [],
            )
              .slice(0, 4)
              .map(
                (c) =>
                  `${c.tagName}${c.getAttribute("type") ? ":" + c.getAttribute("type") : ""}` +
                  `${c.getAttribute("role") ? "[" + c.getAttribute("role") + "]" : ""}`,
              );
            return {
              tag: node.tagName,
              type: node.getAttribute("type"),
              painted: r.width > 0 && r.height > 0 && st.visibility !== "hidden",
              required: node.getAttribute("required") !== null || node.getAttribute("aria-required") === "true",
              controls,
              id: node.getAttribute("data-automation-id") ?? node.id ?? null,
              widget: near?.getAttribute("data-automation-id") ?? null,
              // A chosen value usually lands in a sibling element rather than
              // back in the box that searched for it.
              chosen: (near?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
              // The frames around it, outermost last: what each is and how
              // many words it holds. Counts only; the words may be anyone's.
              frames: (() => {
                const out = [];
                let b = node.parentElement;
                for (let d = 0; b && d < 3; d++, b = b.parentElement) {
                  out.push(`${b.tagName.toLowerCase()}.${String(b.className ?? "").split(/\s+/)[0].replace(/[^A-Za-z_-]/g, "").slice(0, 18)}:${(b.innerText ?? "").trim().length}w${b.querySelector("input[type=hidden]") ? "+hidden" : ""}`);
                }
                return out;
              })(),
              sameLabelCount: node.getAttribute("aria-label")
                ? document.querySelectorAll(
                    `[aria-label="${CSS.escape(node.getAttribute("aria-label"))}"]`,
                  ).length
                : null,
            };
          })
          .catch(() => null);
        console.log(`    missing "${String(label).slice(0, 34)}": ${JSON.stringify(about)}`);

        missing.push(String(label).slice(0, 60));
      } catch {
        // A field that cannot be read is not evidence that it is empty.
      }
    }
    for (const [key, g] of groups) {
      if (g.answered) continue;
      missing.push(g.ask ? `${g.ask.slice(0, 70)} [${String(key).slice(0, 28)}]` : String(key).slice(0, 60));
    }
    if (resumeWanted && resumeNote !== "resume attached") missing.push(resumeNote);
    for (const q of wrongHeld) missing.push(`a list would not take the answer on file for "${q}"`);

    // A password among the missing items is a sign-in wall that was not
    // caught above, not a form the applier failed to fill. Reporting it as
    // "1 required item is still empty: password" invites you to go and type
    // one, when the actual answer is that the applier should have registered.
    if (missing.some((m) => /password/i.test(m))) {
      const adp = await adpSignInWall(page);
      if (adp) return { ...adp, filled };
      if (profile.create_accounts !== true) {
        return {
          status: "needs_help",
          help_reason: "login",
          filled,
          note:
            "This portal needs an account. Turn on account creation in " +
            "Settings → applying to let the applier register.",
        };
      }

      // Register HERE rather than report a wall.
      //
      // The check after revealForm waits four seconds for a password field,
      // and these screens render later than that — AT&T's did. Widening that
      // timeout is guessing at a number; arriving at this line is proof. A
      // required password field that is still empty IS the wall, whenever it
      // chose to appear.
      const account = await ensureAccount(page, profile, job);
      if (!account.ok) {
        return {
          status: "needs_help",
          help_reason: account.reason === "email_verification" ? "email_verification" : "login",
          filled,
          note:
            account.reason === "email_verification"
              ? "Registered, and the portal emailed a verification code. The account is saved " +
                "in Settings → applying."
              : signInWallNote(account),
        };
      }
      // Getting past the wall — by registering OR by signing in — earns
      // another pass, because the application itself is a screen further on
      // and this one is spent.
      //
      // I restricted this to newly created accounts a moment ago, out of a
      // worry about looping that turns out to be already handled: claim_next_job
      // only picks jobs with attempts < 3 and increments on every claim, so a
      // job gets three passes and then stops being offered whatever happens
      // here. That restriction meant a SUCCESSFUL sign-in parked the job,
      // which is the opposite of what it should do.
      return {
        status: "queued",
        help_reason: "registered",
        filled,
        note: account.created
          ? "Account created for this portal and saved in Settings → applying. " +
            "Requeued to apply with it."
          : "Signed in with the saved account for this portal. Requeued to apply.",
      };
    }

    if (missing.length) {
      // With the portal's own unanswered refusals of this screen first (stopnote.mjs).
      const named = [...new Set(stopNoteItems(missing, refusedHere, [...unknown, ...unanswered.map(String)]))];
      if (named.length > missing.length) console.log(`    the screen was also refused over ${named.length - missing.length} question(s) with no answer on file; named in the note`);
      missing.splice(0, missing.length, ...named);
      const list = [...new Set(missing)].slice(0, 5).join("; ");
      return {
        status: "needs_help",
        // A form that will not go without part of a social security number
        // or a birth date is never completed by this system, so it is not
        // one of the kinds tried again after each change.
        help_reason: /social security|\bssn\b|date of birth|birth ?date/i.test(missing.join("; ")) ? "private_detail" : "incomplete",
        filled,
        note: (
          (HISTORY_WAIT.has(job.id) ? `A previous employer's street address is the person's to confirm (${[...HISTORY_WAIT.get(job.id)].slice(0, 2).join("; ")}). ` : "") +
          `Filled ${filled} fields, but ${missing.length} required item` +
          `${missing.length === 1 ? " is" : "s are"} still empty — submitting would be ` +
          `rejected. Stopped before clicking: ${list}`).slice(0, 300),
      };
    }

    const submit = await findSubmit(page, form);

    if (!submit) {
      // A form with no submit button and a page with no form are different
      // failures needing opposite fixes — "we are on the application and
      // cannot finish it" versus "we never reached the application". Reporting
      // both as "no submit button found after filling 0 fields" is what made
      // 25 Workday postings look like one problem when they were another.
      // A screen of the application that refused to move on is the
      // application, whatever it is drawn with (formkit.mjs): said as that
      // before anything below reads it as a page with no form.
      if (blockedBy.length) {
        // The questions the portal's own error list cut short, read whole from the page and kept for the person (wording.mjs).
        const whole = await wholeRefused(form, refusalNames(blockedBy), [...unknown, ...unanswered.map(String)]).catch(() => []);
        if (whole.length) await recordUnknowns(whole).catch(() => {});
        return refusedScreen(filled, blockedBy, [...unknown, ...unanswered.map(String), ...whole]);
      }
      // Workday draws a screen of questions with buttons that open lists and
      // groups of role=radio, and no input among them: those are fields.
      // Every input as before (a hidden one included: what follows reads a
      // page by them), and the drawn controls besides.
      const controls = await form.$$(`input, textarea, select, ${FIELD_SELECTOR}`).catch(() => []);
      // An account step whose only control is a picker (Workday's language
      // list) and whose boxes are drawn after "Sign in with email" (signinstep.mjs).
      const bareSignIn = controls.length > 0 && filled === 0 && !blockedBy.length && signInStepShape(await readSignInStep(page)) !== "";
      if (controls.length === 0 || bareSignIn) {
        // A step that is nothing but "Take Assessment": the employer's own
        // test, which is the applicant's to sit. Everything before it is
        // filled in and kept by the portal.
        const assessment = await page
          .evaluate(() =>
            Array.from(document.querySelectorAll("a, button, [role=button]")).some((b) =>
              /^(take|start|begin|launch|continue) (the |your )?assessments?\b/i.test((b.innerText ?? "").replace(/\s+/g, " ").trim()),
            ),
          )
          .catch(() => false);
        if (assessment) {
          console.log("    the next step is an assessment the employer sets; that one is the applicant's own");
          return {
            status: "needs_help",
            help_reason: "assessment",
            filled,
            note:
              "Everything up to the employer's assessment is filled in and saved in the portal. " +
              "The assessment itself is yours: open the posting, sign in with the account in " +
              "Settings, and press Take Assessment.",
          };
        }
        // A page titled "Sign In" with nothing on it is a wall that did not
        // render, not a posting without a form. Registering is the answer to
        // that, and reporting "no fields at all" sent six of them to the
        // attention queue instead.
        const looksLikeWall = bareSignIn || await page
          .evaluate(() => /sign ?in|log ?in|create account/i.test(document.title ?? ""))
          .catch(() => false);
        // Not when a screen of the application has just refused to move on:
        // that is a step with nothing but buttons on it, well past any
        // sign-in, and what it said is the thing to report.
        if (looksLikeWall && !blockedBy.length) {
          console.log(
            `    the page is a sign-in wall with no fields rendered; ` +
              `account creation is ${profile.create_accounts === true ? "on" : "OFF"}`,
          );
          // A page read while it was still being drawn looks the same. Give
          // it a few seconds; fields that turn up mean there was no wall.
          // (A bare sign-in step was read with no box shown: its hidden
          // inputs are not boxes that turned up late.)
          const late = bareSignIn ? null : await until(
            async () => ((await form.$$("input, textarea, select").catch(() => [])).length > 0 ? true : null),
            8000,
            1000,
          );
          if (late) {
            console.log("    fields appeared a moment later — the page was still loading; requeued");
            return {
              status: "queued",
              help_reason: "registered",
              note: "The page was still being drawn when it was read. Requeued to apply.",
            };
          }
          const adp = await adpSignInWall(page);
          if (adp) return adp;
          if (profile.create_accounts === true) {
            const account = await ensureAccount(page, profile, job);
            console.log(
              `    registering at that wall: ${account.ok ? "got in" : account.reason}`,
            );
            if (account.ok) {
              return {
                status: "queued",
                help_reason: "registered",
                note: "Signed in at a wall that had rendered no fields. Requeued to apply.",
              };
            }
            return {
              status: "needs_help",
              help_reason: "login",
              note: account.reason === "security_questions" ? SECURITY_QUESTIONS_NOTE : `This portal's sign-in rendered no fields at all: ${account.reason}`.slice(0, 300),
            };
          }
          // The account step, and account creation off: said as that.
          if (bareSignIn) {
            return {
              status: "needs_help",
              help_reason: "login",
              filled,
              note: "This portal needs an account. Turn on account creation in Settings to let the applier register.",
            };
          }
        }
        // Three Booz Allen postings came back this way run after run, and
        // "no fields at all" cannot tell a withdrawn posting from a wall.
        const where = await page
          .evaluate(() => ({
            title: (document.title ?? "").slice(0, 70),
            heading: (document.querySelector("h1, h2")?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 70),
            buttons: Array.from(document.querySelectorAll("a, button, [role=button]"))
              .map((b) => (b.innerText ?? "").replace(/\s+/g, " ").trim())
              .filter((t) => t && t.length < 30)
              .slice(0, 8),
          }))
          .catch(() => null);
        console.log(`    no form here: ${JSON.stringify(where)}`);
        // The portal's own maintenance or outage page: not a posting without
        // a form, and not one to give up on. Put back for a later run, and
        // the employer's other postings wait with it.
        if (where && portalDown(where)) {
          console.log("    the portal says it is unavailable for the moment; put back for a later run");
          return { status: "queued", help_reason: null, portalDown: true, note: PORTAL_DOWN_NOTE };
        }
        if (await postingGone(page)) {
          console.log("    the page says the posting is no longer open");
          return { status: "skipped", skip_reason: "the posting is no longer open, by its own page" };
        }
        // And the page's shape, where its words say nothing: an application
        // drawn inside components of the portal's own, in another tab, or
        // behind a check, all read as "no fields" from the outside.
        {
          const shapeOf = (pg) =>
            pg
              .evaluate(() => {
                const deep = (root, out = []) => {
                  for (const n of root.querySelectorAll("*")) {
                    out.push(n);
                    if (n.shadowRoot) deep(n.shadowRoot, out);
                  }
                  return out;
                };
                const all = deep(document);
                const own = {};
                for (const n of all) {
                  const t = n.tagName.toLowerCase();
                  if (t.includes("-")) own[t] = (own[t] ?? 0) + 1;
                }
                return {
                  host: location.hostname.split(".").slice(-2).join("."),
                  // Only the words a portal's own addresses are built from;
                  // anything else in a path may be an employer's name.
                  path: location.pathname.split("/").filter(Boolean).map((x) => (/^(oneclick-ui|company|publication|jobs?|apply|careers?|application|candidate|recruitment|posting|job-details?|en|us|en-us)$/i.test(x) ? x.toLowerCase() : "#")).slice(0, 6).join("/"),
                  text: (document.body?.innerText ?? "").length,
                  shadows: all.filter((n) => n.shadowRoot).length,
                  inputs: all.filter((n) => /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)).length,
                  own: Object.entries(own).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, c]) => `${t}:${c}`),
                  checks: Array.from(document.querySelectorAll("iframe")).map((f) => (f.src.match(/captcha-delivery|datadome|recaptcha|hcaptcha|turnstile|arkoselabs|perimeterx/i) ?? [""])[0]).filter(Boolean),
                  frames: document.querySelectorAll("iframe").length,
                };
              })
              .catch(() => null);
          const tabs = context.pages();
          const here = await shapeOf(page);
          console.log(`    no form here, by shape: ${JSON.stringify({ tabs: tabs.length, here, others: await Promise.all(tabs.filter((t) => t !== page).slice(0, 2).map(shapeOf)) })}`);
          // An empty page with a check's frame on it is the check: the
          // portal is asking this visitor to prove it is a person. That is
          // not got around; it is said, so the posting can be applied to by
          // hand and the employer's other postings are not sent to the same
          // wall in this run.
          if (here && here.checks.length && here.inputs === 0 && here.text < 400) {
            return {
              status: "needs_help",
              help_reason: "captcha",
              note: `This portal asks an automated visitor to prove it is a person before it shows the application (a ${here.checks.slice(0, 2).join(", ")} frame on an otherwise empty page, seen). Open the posting and apply by hand.`,
            };
          }
        }

        return {
          status: "needs_help",
          help_reason: "no_form",
          note:
            "Never reached an application form — the page has no fields on it at all. " +
            "It is most likely still the job description, with the form behind an " +
            "Apply button or a sign-in.",
        };
      }
      // "No submit button" is only the truth when nothing stopped us on the
      // way. On a Workday wizard the real answer is almost always that a
      // screen refused to advance, and the portal named the fields it was
      // unhappy with — report THAT, not the absence of a button we were
      // never going to reach.
      if (blockedBy.length) {
        // The questions the portal's own error list cut short, read whole from the page and kept for the person (wording.mjs).
        const whole = await wholeRefused(form, refusalNames(blockedBy), [...unknown, ...unanswered.map(String)]).catch(() => []);
        if (whole.length) await recordUnknowns(whole).catch(() => {});
        return refusedScreen(filled, blockedBy, [...unknown, ...unanswered.map(String), ...whole]);
      }
      // Say what there is to press. "No submit button" on a form that took
      // eighteen answers means the button is there under a name or a shape
      // this does not look for, and only the page can say which.
      // Kept on the posting's note too, as evidence for the fixture that will
      // fix it: the buttons' words (digits as N) and the number of boxes.
      let offeredNote = "";
      {
        const pressable = await form
          .evaluate(() =>
            Array.from(document.querySelectorAll("button, input[type=submit], input[type=button], [role=button], a[class*=btn i], a[class*=button i]"))
              .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
              .map((b) => [b.tagName.toLowerCase(), b.getAttribute("type") ?? "", b.disabled || b.getAttribute("aria-disabled") === "true" ? "off" : "on",
                           (b.innerText || b.value || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 26)].join("/"))
              .slice(-14),
          )
          .catch(() => null);
        console.log(`    no submit button; what the form offers to press: ${JSON.stringify(pressable)}`);
        const made = await form
          .evaluate(() => {
            const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
            const deep = (root, sel, out = []) => {
              for (const n of root.querySelectorAll("*")) {
                if (n.matches(sel)) out.push(n);
                if (n.shadowRoot) deep(n.shadowRoot, sel, out);
              }
              return out;
            };
            return {
              path: location.pathname.split("/").slice(-2).join("/").slice(0, 40),
              query: location.search.replace(/=[^&]*/g, "=").slice(0, 80),
              headings: deep(document, "h1, h2, h3, [role=heading]").filter(shown).map((h) => (h.innerText || "").replace(/\s+/g, " ").trim().length).slice(0, 6),
              dialogs: deep(document, "[role=dialog], dialog, sdf-dialog, sdf-focus-pane, sdf-modal").filter(shown).map((d) => d.tagName.toLowerCase()).slice(0, 4),
              inputs: deep(document, "input, textarea, select, sdf-input, sdf-select").filter(shown).map((i) => `${i.tagName.toLowerCase()}:${i.getAttribute("type") ?? ""}:${(i.getAttribute("name") || i.id || i.getAttribute("label") || "").replace(/[0-9a-f]{8,}/gi, "#").slice(0, 18)}`).slice(0, 14),
              frames: document.querySelectorAll("iframe").length,
            };
          })
          .catch(() => null);
        console.log(`    no submit button; the page offered ${JSON.stringify(made)}`);
        // A posting that has come down often sends its address on to the
        // employer's job search: a keyword box, a location box, nothing to
        // fill in and nothing to send. That is not a form that failed and
        // not something for a person to finish; the posting is gone.
        // ADP, asked to send its code, answered that the email on the form
        // already has an ADP account: it will not take that person as a
        // guest, only signed in. An account's password is its owner's.
        {
          const said = await page.evaluate(() => (document.body?.innerText ?? "").slice(0, 8000)).catch(() => "");
          if (/another user account already exists with the provided email/i.test(said)) {
            // ADP takes a guest only under an address it holds no account
            // for, and says to use another. A Gmail address has others that
            // are the same mailbox: anything after a plus sign before the @
            // is delivered to the same person, and the code ADP sends
            // arrives where every other code is read. The posting is put
            // back and taken up again under that address; where the mailbox
            // is not Gmail, or that address has been tried, it is the
            // owner's to sign in.
            const alias = adpAlias(profile?.email);
            const wasPutBack = /plus-address/.test(String(job.last_error ?? ""));
            // What ADP offers a person who does have an account: looked at
            // once a run, by shape, and nothing pressed beyond the way in.
            // ADP's sign-in asks for a code it says it has mailed; none reached
            // the mailbox in an afternoon of asking. ADP_SIGNIN=1 turns the
            // attempt back on.
            if (process.env.ADP_SIGNIN === "1" && !ADP_SIGNED.has(job.id)) {
              ADP_SIGNED.add(job.id);
              const lay = (pg) =>
                pg
                  .evaluate(() => {
                    const deep = (r, out = []) => {
                      for (const n of r.querySelectorAll("*")) {
                        out.push(n);
                        if (n.shadowRoot) deep(n.shadowRoot, out);
                      }
                      return out;
                    };
                    const all = deep(document);
                    const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
                    const words = (e) => (e.innerText || e.getAttribute("label") || e.getAttribute("aria-label") || e.value || "").replace(/\s+/g, " ").trim().slice(0, 34);
                    return {
                      host: location.hostname.split(".").slice(-2).join("."),
                      path: location.pathname.split("/").filter(Boolean).map((x) => (x.length > 22 ? "#" : x)).slice(0, 5).join("/"),
                      ways: all.filter((n) => /^(A|BUTTON|SDF-BUTTON|SDF-LINK)$/.test(n.tagName) && on(n)).map(words).filter((t) => /sign ?in|log ?in|forgot|already|register|create|user id|password|next|continue|verify/i.test(t)).slice(0, 14),
                      boxes: all.filter((n) => /^(INPUT|SDF-INPUT)$/.test(n.tagName) && on(n) && n.type !== "hidden").map((n) => `${n.type || n.tagName.toLowerCase()}:${(n.getAttribute("label") || n.getAttribute("aria-label") || n.name || n.id || "").slice(0, 24)}`).slice(0, 12),
                      frames: document.querySelectorAll("iframe").length,
                    };
                  })
                  .catch(() => null);
              console.log(`    ADP, to someone with an account, offers: ${JSON.stringify(await lay(page))}`);
              let adpHeld = false;
              try {
                const way = page.locator("a, button, sdf-button, sdf-link").filter({ hasText: /^\s*(sign in|log in|already have an account\??( sign in)?)\s*$/i }).first();
                if (await way.isVisible().catch(() => false)) {
                  await way.click({ timeout: 5000 }).catch(() => {});
                  await page.waitForTimeout(5000);
                  console.log(`    ADP's sign-in screen: ${JSON.stringify(await lay(page))}`);
                  // Its sign-in asks one thing first: the email or the mobile
                  // number. The email is typed, key by key as ADP's boxes
                  // need, and what it asks next is read by shape.
                  const box = page.locator('input[type=text], input[type=email], input:not([type])').filter({ visible: true }).first();
                  if (profile?.email && (await box.isVisible().catch(() => false))) {
                    await box.click({ timeout: 4000 }).catch(() => {});
                    await page.keyboard.press("Control+A").catch(() => {});
                    await page.keyboard.type(profile.email, { delay: 35 });
                    await page.waitForTimeout(1600);
                    let askedAt = Date.now();
                    const held = await box.evaluate((b) => String(b.value ?? "").length).catch(() => -1);
                    // Enter, in the box itself: the screen's Continue is the
                    // guest form's too, and pressing it folded the sign-in away.
                    await page.keyboard.press("Enter").catch(() => {});
                    await page.waitForTimeout(1800);
                    const glimpse = async () => {
                      const t = ((await page.evaluate(() => {
                        const deep = (r, out = []) => { for (const n of r.querySelectorAll("*")) { out.push(n); if (n.shadowRoot) deep(n.shadowRoot, out); } return out; };
                        const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
                        return deep(document).filter((n) => /^(SDF-ALERT|SDF-ALERT-TOAST|SDF-FOCUS-PANE|SDF-MODAL|H1|H2|H3|LABEL|SDF-INPUT)$/.test(n.tagName) && on(n)).map((n) => (n.tagName === "SDF-INPUT" ? `[box ${n.getAttribute("label") || ""}]` : (n.innerText || "")).replace(/\s+/g, " ").trim().slice(0, 110)).filter(Boolean).slice(0, 10);
                      }).catch(() => [])) || []);
                      return t.map((x) => x.replace(/\S+@\S+/g, "[address]").replace(/\d/g, "#"));
                    };
                    console.log(`    the box held ${held} character(s); a moment after Enter ADP shows: ${JSON.stringify(await glimpse())}`);
                    await page.waitForTimeout(4500);
                    let next = await lay(page);
                    if ((next?.boxes ?? []).length === 1 && /email or mobile/i.test(next.boxes[0])) {
                      // Enter did nothing: the button that follows the box.
                      const pressed = await box.evaluate((b) => {
                        const deep = (r, out = []) => { for (const n of r.querySelectorAll("*")) { out.push(n); if (n.shadowRoot) deep(n.shadowRoot, out); } return out; };
                        const all = deep(document);
                        const at = all.indexOf(b);
                        const btn = all.slice(at + 1).find((n) => /^(SDF-BUTTON|BUTTON)$/.test(n.tagName) && /^\s*(continue|next)\s*$/i.test(n.innerText || "") && n.getBoundingClientRect().width > 0);
                        if (btn) { btn.click(); return true; }
                        return false;
                      }).catch(() => false);
                      console.log(`    Enter left the screen as it was; the button after the box ${pressed ? "was pressed" : "was not found"}`);
                      await page.waitForTimeout(6000);
                      next = await lay(page);
                      console.log(`    and then ADP shows: ${JSON.stringify(await glimpse())}`);
                    }
                    // The email folded the sign-in back to the guest form. The
                    // account may be held under the mobile number instead.
                    const digits = String(profile.email);
                    if ((next?.boxes ?? []).some((x) => /first name/i.test(x))) {
                      await way.click({ timeout: 5000 }).catch(() => {});
                      await page.waitForTimeout(3000);
                      if (await box.isVisible().catch(() => false)) {
                        await box.click({ timeout: 4000 }).catch(() => {});
                        await page.keyboard.press("Control+A").catch(() => {});
                        await page.keyboard.type(digits, { delay: 70 });
                        await page.waitForTimeout(2500);
                        askedAt = Date.now();
                        await page.keyboard.press("Enter").catch(() => {});
                        await page.waitForTimeout(1500);
                        console.log(`    on a second, slower go ADP shows: ${JSON.stringify(await glimpse())}`);
                        await page.waitForTimeout(5000);
                        next = await lay(page);
                        console.log(`    and a little later: ${JSON.stringify(await glimpse())}`);
                      }
                    }
                    console.log(`    after the email, ADP's sign-in asks: ${JSON.stringify(next)}`);
                    const text = ((await page.evaluate(() => (document.body?.innerText ?? "").slice(0, 6000)).catch(() => "")) || "").replace(/\S+@\S+/g, "[address]").replace(/\d/g, "#").replace(/\s+/g, " ");
                    console.log(`    it says: ${JSON.stringify((text.match(/[^.]{0,90}(code|password|verif|sent)[^.]{0,90}/gi) ?? []).slice(0, 4))}`);
                    let inside = await adpVerify(page, job).catch(() => false);
                    if (!inside) {
                      // A code already sent, and a box waiting for it.
                      const wantsPassword = await page.locator("input[type=password]").filter({ visible: true }).first().isVisible().catch(() => false);
                      const codeBox = page.locator('input[type=text], input[type=tel], input[type=number], input:not([type])').filter({ visible: true }).last();
                      const backAtGuest = (next?.boxes ?? []).some((x) => /first name/i.test(x));
                      if (backAtGuest) console.log("    ADP's sign-in fell back to its guest form");
                      if (!backAtGuest && !wantsPassword && /code/i.test(text) && (await codeBox.isVisible().catch(() => false))) {
                        const code = await waitForVerificationCode(hostOf(page.url()), job.company, 9, 10_000, askedAt);
                        if (code) {
                          await codeBox.click({ timeout: 3000 }).catch(() => {});
                          await page.keyboard.type(code, { delay: 60 });
                          await page.waitForTimeout(600);
                          const ok = page.locator("sdf-button, button").filter({ hasText: /^\s*(verify|submit|continue|confirm|next|sign in|done)\s*$/i }).filter({ visible: true }).first();
                          if (await ok.isVisible().catch(() => false)) await ok.click({ timeout: 5000 }).catch(() => {});
                          else await page.keyboard.press("Enter").catch(() => {});
                          await page.waitForTimeout(6000);
                          const now = await lay(page);
                          inside = !(now?.boxes ?? []).some((x) => /verification c/i.test(x));
                          if (!inside) console.log(`    ADP did not take the code: ${JSON.stringify(await glimpse())}`);
                        } else {
                          console.log("    ADP's sign-in code did not arrive in the mailbox");
                        }
                      } else if (wantsPassword) {
                        console.log("    ADP's sign-in asks for the account's password");
                        // Where the person allowed account recovery: what the
                        // password screen offers, as evidence for building the
                        // reset (its controls' words only, nothing typed).
                        if (profile.account_recovery === true) {
                          const offers = await page.locator("a, button, sdf-button, [role=button]").filter({ visible: true }).allInnerTexts().catch(() => []);
                          console.log(`    ADP's password screen offers: ${JSON.stringify(offers.map((t) => t.replace(/\s+/g, " ").trim()).filter((t) => t && t.length < 40).slice(0, 12))}`);
                        }
                      }
                    }
                    if (inside) {
                      console.log(`    after its code, ADP shows: ${JSON.stringify(await lay(page))}`);
                      // Signed in, in this same browser: the posting is taken
                      // up again from the top.
                      return await applyToJobOnce(context, job, profile, answers);
                    }
                  }
                } else {
                  console.log("    ADP shows no plain sign-in on this screen");
                }
              } catch (e) {
                console.log(`    ADP's sign-in could not be looked at: ${String(e?.message ?? e).slice(0, 80)}`);
              } finally {
                if (adpHeld) ADP_BUSY.on = false;
              }
            }
            // Tried, on two postings: ADP answered the plus-address exactly as
            // it answered the address — it knows them for one mailbox. So it
            // is not tried; the account is its owner's to sign in to.
            if (false && alias && !ADP_ALIAS.tried.has(job.id) && !wasPutBack) {
              ADP_ALIAS.use = true;
              ADP_ALIAS.tried.add(job.id);
              for (const k of [...RETYPED]) if (k.startsWith(`${job.id}:`)) RETYPED.delete(k);
              console.log("    ADP holds an account under the email on file; taking this up again under the same mailbox's plus-address");
              return { status: "queued", help_reason: null, note: "ADP holds an account under the email on file; retried under the same mailbox's plus-address." };
            }
            // Evidence for building ADP's sign-in from what it really shows,
            // not from a guess: this screen by shape, and once a run the
            // screen behind ADP's own plain "Sign in" (never a third
            // party's), by shape too. Nothing is typed into either.
            await logAdpShape(page, "ADP's form, after it said an account exists");
            let looked = false;
            if (!ADP_LOOKED.done) {
              ADP_LOOKED.done = true;
              const THIRD = /google|linkedin|apple|facebook|microsoft|github|okta|\bsso\b|single[- ]sign/i;
              const way = page.locator("a, button, sdf-button, sdf-link").filter({ hasText: /^\s*(sign in|log in|already have an account\??( sign in)?)\s*$/i }).filter({ visible: true });
              for (let k = 0, n = Math.min(await way.count().catch(() => 0), 6); k < n && !looked; k++) {
                const one = way.nth(k);
                if (THIRD.test((await one.innerText().catch(() => "")) || "")) continue;
                await one.click({ timeout: 5000 }).catch(() => {});
                await page.waitForTimeout(5000);
                looked = (await logAdpShape(page, "ADP sign-in page")) > 0;
              }
              if (!looked) console.log("    ADP shows no plain sign-in to look at on this screen");
            }
            return {
              status: "needs_help",
              help_reason: "login",
              note: `ADP says an account already exists under this email, and takes applications from it only signed in. Open the posting, sign in to ADP, and apply.${looked ? " (ADP's sign-in was recorded by shape, no values, to build it from.)" : ""}`,
            };
          }
        }
        // UKG shows a visitor the posting and a "Sign In", and nothing to
        // apply with: its applications are taken only from an account on
        // that employer's board. Said as that, so it can be done from the
        // owner's own browser, where they are signed in.
        const ukgHosts = [page.url(), ...page.frames().map((f) => f.url())].map((u) => hostOf(u) ?? "").filter(Boolean);
        if (filled === 0 && (job.ats === "ukg" || ukgHosts.some((h) => /ultipro\.com$|ukg\.(com|net)$/i.test(h)))) {
          const seen = await form
            .evaluate(() => {
              const shownEl = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
              const text = (document.body?.innerText ?? "").toLowerCase();
              const press = Array.from(document.querySelectorAll("a, button, [role=button], input[type=button], input[type=submit]")).filter(shownEl).map((b) => (b.innerText || b.value || "").replace(/\s+/g, " ").trim().toLowerCase());
              return { signIn: /\bsign in\b/.test(text), apply: press.some((t) => /^apply( now| for this (job|position))?$/.test(t)), chars: text.length };
            })
            .catch((e) => ({ failed: String(e?.message ?? e).slice(0, 60) }));
          console.log(`    UKG posting, as a visitor sees it: ${JSON.stringify(seen)}`);
          const wall = seen?.signIn === true && seen?.apply === false;
          // Tried on two boards, eight times: the sign-up and its registration page
          // both go through without complaint, and the board then holds no such
          // account — no confirmation mail, no reset mail, the sign-in refused.
          // It is left to the owner's own browser until a board is seen to keep
          // one; UKG_ACCOUNTS=1 turns the attempt back on.
          // UKG_ACCOUNTS=1 is the only switch (owner decision 5: certified first),
          // never in a rehearsal, and only where the person allowed accounts (ukgflow.mjs).
          const rule = ukgAccountsAllowed({ dryRun: DRY_RUN, createAccounts: profile.create_accounts });
          if (wall && rule.go && !UKG_SIGNED.has(job.id)) {
            UKG_SIGNED.add(job.id);
            const account = await ukgAccount(page, form, profile, job).catch((e) => ({ ok: false, reason: String(e?.message ?? e).slice(0, 120) }));
            console.log(`    UKG account: ${account.ok ? "in" : account.reason}`);
            if (rule.test) {
              // The owner's controlled test (decision 6): a second visit in a fresh browser signs in with the saved
              // account (nothing else tried), and the stored password is checked sealed. Booleans only are printed.
              let reuse = null;
              let sealed = null;
              if (account.ok) {
                const fresh = await context.browser().newContext(CONTEXT_OPTIONS).catch(() => null);
                if (fresh) {
                  const p2 = await fresh.newPage();
                  await p2.goto(job.apply_url || job.url, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
                  await p2.waitForTimeout(5000);
                  const again = await ukgAccount(p2, p2, profile, job, { signInOnly: true }).catch(() => ({ ok: false }));
                  reuse = !!again.ok;
                  await fresh.close().catch(() => {});
                }
                const raw = await fetch(`${SUPABASE_URL}/rest/v1/site_accounts?host=eq.${encodeURIComponent(account.key)}&select=password`, { headers: { apikey: ANON_KEY, ...ACT_AS, Authorization: `Bearer ${await token()}` } }).then((r) => r.json()).catch(() => null);
                sealed = Array.isArray(raw) && raw.length ? isSealed(raw[0].password) : false;
              }
              console.log(`    ukg account test: ${JSON.stringify(ukgTestRecord({ account, codeRead: UKG_TEST.codeRead, reuse, sealed, humanCheck: UKG_TEST.humanCheck }))}`);
              // A rehearsal: the posting is not applied to; it goes back as it was.
              return { status: "needs_help", help_reason: "dry_run", note: "The owner's controlled UKG account test (a rehearsal): nothing was submitted." };
            }
            if (account.ok) {
              // Signed in, in this same browser: the posting is taken up
              // again from the top, where it now offers its application.
              return await applyToJobOnce(context, job, profile, answers);
            }
            return {
              status: "needs_help",
              help_reason: account.reason === "human_check" ? "captcha" : "login",
              note: account.reason === "recovery_off" ? ukgRecoveryOffNote() : (ukgStopNote(account.reason) ?? `This employer's board takes applications only from an account, and one could not be made or signed in to: ${account.reason}`).slice(0, 300),
            };
          }
          if (wall) {
            // What its sign-in and its registration ask for, by shape, so
            // an account can be made here as one is on Workday. Looked at
            // once a run; nothing is typed.
            if (!UKG_LOOKED.done) {
              UKG_LOOKED.done = true;
              const shapeNow = () =>
                form
                  .evaluate(() => ({
                    path: location.pathname.split("/").slice(-2).map((x) => (x.length > 20 ? "#" : x)).join("/"),
                    inputs: Array.from(document.querySelectorAll("input, select, textarea")).filter((i) => i.type !== "hidden").map((i) => `${i.type || i.tagName.toLowerCase()}:${(i.name || i.id || i.getAttribute("aria-label") || "").slice(0, 26)}${i.required ? "*" : ""}`).slice(0, 24),
                    buttons: Array.from(document.querySelectorAll("button, a.btn, input[type=submit], a[role=button]")).map((b) => (b.innerText || b.value || "").replace(/\s+/g, " ").trim().slice(0, 26)).filter(Boolean).slice(0, 16),
                    links: Array.from(document.querySelectorAll("a")).map((a) => (a.innerText || "").replace(/\s+/g, " ").trim()).filter((t) => /regist|create|new user|sign up|forgot/i.test(t)).slice(0, 6),
                    checks: Array.from(document.querySelectorAll("iframe")).map((f) => (f.src.match(/recaptcha|hcaptcha|turnstile|captcha/i) ?? [""])[0]).filter(Boolean).length,
                  }))
                  .catch(() => null);
              try {
                await form.getByText(/^\s*sign in\s*$/i).first().click({ timeout: 5000 });
                await page.waitForTimeout(3500);
                console.log(`    UKG sign-in page: ${JSON.stringify(await shapeNow())}`);
                const reg = form.locator('a, button, [role=button], span').filter({ hasText: /^\s*(register|create (an |your )?account|new user\??|sign up)\s*$/i }).first();
                if (await reg.isVisible().catch(() => false)) {
                  await reg.click({ timeout: 5000 }).catch(() => {});
                  await page.waitForTimeout(3500);
                  console.log(`    UKG registration page: ${JSON.stringify(await shapeNow())}`);
                }
              } catch (e) {
                console.log(`    UKG sign-in could not be looked at: ${String(e?.message ?? e).slice(0, 80)}`);
              }
            }
            return {
              status: "needs_help",
              help_reason: "login",
              note: "This employer's board takes applications only from a signed-in account. Open the posting, sign in or register there, and apply.",
            };
          }
        }
        if (filled === 0 && (await postingGone(page))) {
          console.log("    the page says the posting is no longer open");
          return { status: "skipped", skip_reason: "the posting is no longer open, by its own page" };
        }
        // The same on a portal that, for a posting it no longer holds,
        // offers its talent community and nothing to apply to.
        if ((pressable ?? []).some((b) => /join our talent community/i.test(b)) && !(pressable ?? []).some((b) => /\bapply\b/i.test(b)) && !(made?.inputs ?? []).length) {
          console.log("    the portal offers its talent community and no application: the posting is not up");
          return { status: "skipped", skip_reason: "the posting is no longer up: the portal offers only its talent community" };
        }
        const boxes = made?.inputs ?? [];
        if (boxes.length > 0 && boxes.length <= 4 && boxes.every((b) => /search|keyword|location|query/i.test(b))) {
          console.log("    the address now opens the employer's job search, not a posting");
          return { status: "skipped", skip_reason: "the posting is no longer up: its address opens the employer's job search" };
        }
        try {
          const words = [...new Set((pressable ?? []).map((b) => String(Array.isArray(b) ? b[b.length - 1] : b).replace(/\s+/g, " ").replace(/\d+/g, "N").trim()).filter((b) => b && b.length < 40))].slice(0, 8);
          offeredNote = ` The page offered: ${words.join(" | ").slice(0, 160) || "no buttons"}; ${(made?.inputs ?? []).length} box(es).`;
        } catch { /* evidence is a help, never a reason to stop */ }
      }
      return { status: "needs_help", help_reason: "error",
               note: `No submit button found after filling ${filled} fields.${offeredNote}` };
    }

    // Something with a submit button and one box is a search form.
    //
    // A MongoDB posting led to a careers page; the applier typed into its
    // one field, pressed the button beside it and reported an unconfirmed
    // application. An application takes a name and an email at the least, or
    // a resume, so anything short of that is not pressed at all.
    // (A follow-up questionnaire an employer sent is exactly a few boxes and
    // no resume, and is what it says it is.)
    if (filled < 3 && !/attached/.test(String(resumeNote)) && !(job.source === "questionnaire" && filled >= 1)) {
      return {
        status: "needs_help",
        help_reason: "no_form",
        note:
          `The page has a form with only ${filled} fillable field(s) and nowhere for a resume — ` +
          `that is not an application form, so nothing was submitted.`,
      };
    }

    if (DRY_RUN) {
      return { status: "needs_help", help_reason: "dry_run",
               note: `Dry run: filled ${filled} fields, did not submit.` };
    }

    const urlBefore = page.url();
    const formUrlBefore = (() => { try { return form.url(); } catch { return urlBefore; } })();
    // force: true for the same reason as every other click in this file. This
    // was the last unforced one, and the cookie banner taught that lesson six
    // runs in a row: a submit button under a sticky footer does not fail
    // loudly, it just never gets clicked.
    // Wait for the portal to enable its own button.
    //
    // "Clicked submit, but nothing confirmed it" with the form still on
    // screen, three employers running: the button was disabled at the moment
    // it was clicked. Greenhouse keeps Submit disabled until it is satisfied
    // — most often while the resume is still uploading — and force: true
    // skips exactly the check that would have caught that, so a dead button
    // was clicked silently. That force was mine, added this morning for the
    // cookie banner, and it turned a loud failure into a quiet one.
    //
    // So force is right for an overlay and wrong for this. Wait for enabled,
    // then click normally; if it never enables, say THAT, because "nothing
    // confirmed it" sent me looking at validity, iframes and the server while
    // the button sat there greyed out.
    const enabled = await until(
      async () =>
        (await submit.isEnabled().catch(() => false)) &&
        (await submit.evaluate((b) => b.getAttribute("aria-disabled") !== "true").catch(() => true))
          ? true
          : null,
      15_000,
      500,
    );

    if (!enabled) {
      const state = await submit
        .evaluate((b) => ({
          disabled: b.disabled === true,
          ariaDisabled: b.getAttribute("aria-disabled"),
          text: (b.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 30),
        }))
        .catch(() => null);
      console.log(`    submit never enabled: ${JSON.stringify(state)}`);
      return {
        status: "needs_help",
        help_reason: "incomplete",
        filled,
        note:
          `Filled ${filled} fields, but the portal never enabled its own Submit button ` +
          `(it stayed disabled for 15s). Something on the form is still unsatisfied — ` +
          `most often a resume still uploading, or a field it wants in another format.`,
      };
    }

    // What the page was already saying before anything was submitted.
    //
    // Workday's review screen carries a role=alert reading "<file>
    // successfully uploaded" from the moment the resume went up. The watch
    // below stopped on ANY alert, so on Workday it stopped at once — before
    // the confirmation could render — and the report then offered that upload
    // notice as the error. Applications that had been walked through all five
    // screens and submitted were filed as failures. Only what appears AFTER
    // the click says anything about the click.
    const NOTICES =
      '[role=alert], [aria-invalid="true"], .error, .field-error, .error-message, [class*="error" i], [data-error]';
    const noticeTexts = () =>
      form
        .$$eval(NOTICES, (els) =>
          els.map((e) => (e.innerText || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim()),
        )
        .catch(() => []);
    // Click a button already known to be enabled.
    //
    // Playwright's own click also insists the element be "visible and
    // stable", and MongoDB's submit failed exactly that for ten seconds while
    // being perfectly pressable. Force is safe HERE and only here: it skips
    // the checks, and the one that matters — enabled — has just been made by
    // hand. Forcing before that check is what clicked a dead button all
    // afternoon.
    const press = async (btn, { ready = false } = {}) => {
      if (!ready) await btn.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
      traceSubmit(job.id, "click");
      try {
        await btn.click({ timeout: 4000 });
        traceSubmit(job.id, "clicked");
        return;
      } catch {}
      try {
        await btn.click({ timeout: 4000, force: true });
        traceSubmit(job.id, "clicked");
        return;
      } catch {}
      // MongoDB's button is "outside of the viewport" even after scrolling —
      // a tall form in a short frame — and a forced click still needs a point
      // on screen to aim at. The button is enabled and it is the right one,
      // so deliver the click to it directly; a submit button takes that the
      // same way it takes a finger.
      await btn.evaluate((b) => b.click());
      traceSubmit(job.id, "clicked");
    };
    const whenEnabled = (btn, ms = 15_000) =>
      until(
        async () =>
          (await btn.isEnabled().catch(() => false)) &&
          (await btn.evaluate((b) => b.getAttribute("aria-disabled") !== "true").catch(() => true))
            ? true
            : null,
        ms,
        500,
      );

    const before = await noticeTexts();
    const saidBefore = new Set(before.filter(Boolean));
    const invalidBefore = await form.$$('[aria-invalid="true"]').then((e) => e.length).catch(() => 0);
    // Never an error, whenever it appears.
    // Nor is a portal saying what it is doing with a form it has accepted:
    // "You're all set! Saving candidate info…" was read as a refusal, and an
    // application that had gone through was filed as one that had not.
    // Nor is a screen reader's word that another page has opened: Workday,
    // its Submit pressed, went to its job search and announced "Search for
    // Jobs page is loaded" in an alert. That was read as the form's refusal,
    // filed as an error, and the same two postings were offered again after
    // the next change and submitted a second time (28 Nov).
    const BENIGN = /successfully uploaded|upload(ed)? (complete|success)|\.(pdf|docx?)\b|^saving\b|^submitting\b|^loading\b|^please wait\b|^processing\b|^uploading\b|you.{0,2}re all set|\bpage (is |has )?(now )?(loaded|loading)\b/i;
    const freshNotices = async () =>
      (await noticeTexts()).filter((t) => t && t.length < 200 && !saidBefore.has(t) && !BENIGN.test(t));

    // The last word before the press: written down, the switch and the
    // day's cap read again (beforeFinalSubmit). Not pressed: nothing was
    // sent, and the posting goes back as it was.
    //
    // The press is written down as late as it can be and still come before
    // the click: the button is scrolled to and Playwright's own checks on
    // it (shown, steady, enabled, nothing lying over it) are made first,
    // without clicking (trial), so between the mark and the click there is
    // the click alone. A runner killed in that moment leaves a posting
    // marked and never pressed, which is held as sent and unconfirmed: the
    // safe side, since from the record a press there cannot be told from
    // one that went (killed-mid-submit, loadtest/e2e/scenarios.mjs).
    // What the page said before the press: words of thanks already there
    // ("Thank you for your interest in ..." over the form) are no evidence
    // after it, and were read as a confirmation of a form that sent nothing
    // (agentfixtures.mjs elm). Then they count only with the form gone.
    // Read before the gate, so that between the mark and the click there
    // is still the click alone.
    const pageBefore = `${await form.evaluate(() => document.body?.innerText ?? "").catch(() => "")}\n${await page.innerText("body").catch(() => "")}`.toLowerCase();
    await submit.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    await submit.click({ trial: true, timeout: 4000 }).catch(() => {});
    {
      const gate = await beforeFinalSubmit(job, "form");
      if (!gate.ok) return { ...gate.outcome, filled };
    }
    await press(submit, { ready: true });

    // Read the FORM's document, not the top one.
    //
    // Greenhouse embeds its application in an iframe at
    // job-boards.greenhouse.io/embed/job_app, so everything it answers with —
    // the thank-you, a rejected field, the security-code prompt — renders
    // inside that frame. Every read here used page.innerText("body"), which
    // is the top-level document, so a submission that worked looked exactly
    // like one that did nothing: the inputs were still there (form.$$ is
    // frame-scoped and could see them), the top URL had not changed (the
    // IFRAME navigated), and no confirmation text existed anywhere this
    // looked.
    //
    // A real submission to Block proved it: Greenhouse emailed a security
    // code at 1:06pm for an application this run had just filed, while the
    // run was recording that nothing confirmed it. It had already gone
    // through. The theory being tested at that moment — that the browser was
    // silently refusing the submit on validity — was wrong.
    let formGoneNow = false;
    const bodyText = async () => {
      const inFrame = await form
        .evaluate(() => document.body?.innerText ?? "")
        .catch(() => "");
      const inPage = await page.innerText("body").catch(() => "");
      if (thanksBefore) formGoneNow = await form.$$("input:not([type=hidden]), textarea, select").then((e) => e.length < 3).catch(() => true);
      return `${inFrame}\n${inPage}`.toLowerCase();
    };

    const landed = (t) => landedWords(t) && (!thanksBefore || formGoneNow);
    const landedWords = (t) =>
      // "Thanks for taking the time to apply to MongoDB!" — two applications
      // were submitted, verified by emailed code and accepted, and then filed
      // as unconfirmed because the thank-you was not one of four spellings.
      /thank you|thanks for (taking the time|applying|your (application|interest|submission)|submitting)|thanks,? we|application (has been )?(received|submitted|sent|complete)|we('ve| have) (received|got)|successfully (applied|submitted)|your application (is|was|has been) (in|received|submitted|sent)|submitted your application|application confirmation|we('ll| will) (be in touch|review your application)|while we review your application/.test(
        t,
      ) ||
      // Oracle's own screen once a form is accepted, shown while it saves.
      (ON_ORACLE && /you.{0,2}re all set/.test(t));
    const ON_ORACLE = /\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "");
    const thanksBefore = landedWords(pageBefore);

    // The confirmation where the reading of the form's frame and the top
    // page cannot see it (formkit.mjs): the address went on to the portal's
    // own confirmation page ("/confirmation", "/thank-you") with the form
    // gone from it; or the thank-you was drawn in a new frame of the same
    // portal, the form's own frame replaced (an employer's board that embeds
    // Greenhouse). Evidence of the same kind as the words: nothing is ever
    // pressed again on it, and a page that only mentions thanks is not it.
    const confirmedElsewhere = async () => {
      const formGone = await form.$$("input:not([type=hidden]), textarea, select").then((e) => e.length < 3).catch(() => true);
      const nowForm = (() => { try { return form.url(); } catch { return ""; } })();
      if (formGone && (confirmationAddress(urlBefore, page.url()) || (nowForm && confirmationAddress(formUrlBefore, nowForm)))) return "the portal's confirmation address";
      // Ashby draws its confirmation in a box of its own class in place of
      // the form, whatever words its employer put in it.
      if (formGone && (await form.evaluate(() => { const c = document.querySelector(".ashby-application-form-success-container"); return Boolean(c && c.getBoundingClientRect().height > 0); }).catch(() => false))) return "Ashby's own confirmation";
      const home = hostOf(formUrlBefore) ?? "";
      for (const f of page.frames()) {
        if (f === form || f === page.mainFrame()) continue;
        const h = hostOf(f.url()) ?? "";
        if (!h || !(h === home || (/greenhouse\.io$/i.test(h) && /greenhouse\.io$/i.test(home)))) continue;
        const seen = await f
          .evaluate(() => ({ text: (document.body?.innerText ?? "").toLowerCase().slice(0, 6000), boxes: document.querySelectorAll("input:not([type=hidden]), textarea, select").length }))
          .catch(() => null);
        if (seen && seen.boxes < 3 && landedWords(seen.text)) return "a frame of the same portal";
      }
      return null;
    };
    let confirmedBy = null;

    // Poll instead of sleeping once. The old code waited exactly 5s and read
    // the page a single time, so a confirmation that rendered at 6s was
    // recorded as "nothing confirmed it" — the submission went through and
    // the job was parked for a human anyway. Greenhouse posts the form over
    // XHR and swaps in the thank-you after; the response time is not ours to
    // predict, so watch for whichever arrives first and stop there.
    let after = "";
    await until(async () => {
      after = await bodyText();
      if (landed(after)) return true;
      if ((confirmedBy = await confirmedElsewhere())) return true;
      if (/security code|verification code|enter the code|resubmit your application/.test(after)) return true;
      if ((await freshNotices()).length > 0) return true;
      const invalidNow = await form.$$('[aria-invalid="true"]').then((e) => e.length).catch(() => 0);
      return invalidNow > invalidBefore;
    }, 25_000, 1000);
    if (!after) after = await bodyText();

    // A security code, emailed the moment the form was submitted.
    //
    // Greenhouse answers a submission with "Copy and paste this code into
    // the security code field on your application" and eight digits, then
    // waits. Without reading it the application stops one step from done —
    // everything filled, resume attached, and the last thing between it and
    // the employer sitting in a mailbox this system can already read.
    if (!landed(after) && !confirmedBy && /security code|verification code|enter the code|resubmit your application/.test(after)) {
      // Find the box by where it is, not by what it might be called.
      //
      // Datadog's form was valid, submitted, and showing the security-code
      // prompt — and the applier walked away, because it looked for an input
      // with "code" in its name and Greenhouse's has none. So: a one-time-code
      // input if the page declares one; otherwise the first empty text box
      // inside the smallest piece of the page that mentions the code. Never a
      // postal, country or dial code, which the old selector would have
      // happily typed a security code into.
      const found = await form
        .evaluateHandle(() => {
          const shown = (e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const usable = (i) =>
            shown(i) &&
            !i.value &&
            !i.disabled &&
            !/hidden|file|checkbox|radio|submit|button|search/.test(i.type || "") &&
            !/postal|zip|country|dial|area|phone|promo|referr/i.test(`${i.name} ${i.id} ${i.getAttribute("aria-label") || ""}`);

          const declared = Array.from(
            document.querySelectorAll(
              'input[autocomplete="one-time-code"], input[name*="security" i], input[id*="security" i], input[aria-label*="security code" i], input[name*="verif" i], input[id*="verif" i], input[name*="otp" i], input[id*="otp" i], input[name*="code" i], input[id*="code" i], input[placeholder*="code" i]',
            ),
          ).find(usable);
          if (declared) return declared;

          const mentions = Array.from(document.querySelectorAll("label, legend, p, span, div, h2, h3, h4"))
            .filter((e) => /security code|verification code/i.test(e.innerText || ""))
            .sort((a, b) => (a.innerText || "").length - (b.innerText || "").length)
            .slice(0, 8);
          for (const m of mentions) {
            let box = m;
            for (let d = 0; box && d < 4; d++, box = box.parentElement) {
              const input = Array.from(box.querySelectorAll("input")).find(usable);
              if (input) return input;
            }
          }
          return null;
        })
        .catch(() => null);
      const box = found ? found.asElement() : null;

      if (!box) {
        // Say what IS there, so this is the last run that cannot find it.
        const empties = await form
          .evaluate(() =>
            Array.from(document.querySelectorAll("input"))
              .filter((i) => {
                const r = i.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && !i.value && !/hidden|file|checkbox|radio/.test(i.type || "");
              })
              .slice(0, 8)
              .map((i) => ({
                name: (i.name || "").slice(0, 30),
                id: (i.id || "").slice(0, 30),
                type: i.type,
                max: i.maxLength,
                aria: (i.getAttribute("aria-label") || "").slice(0, 30),
              })),
          )
          .catch(() => null);
        console.log(`    code prompt is showing but no box was found; empty inputs: ${JSON.stringify(empties)}`);
        return {
          status: "needs_help",
          help_reason: "email_verification",
          filled,
          note:
            "The application was submitted and the portal is asking for the security code it " +
            "emailed, but the box to type it into could not be found. Enter the code from the " +
            "email by hand to finish it.",
        };
      }

      const shape = await box
        .evaluate((i) => ({ name: (i.name || "").slice(0, 30), id: (i.id || "").slice(0, 30), max: i.maxLength }))
        .catch(() => ({}));
      console.log(`    the portal wants an emailed security code (box ${JSON.stringify(shape)}); waiting for it`);

      // The employer, so four workers applying at once cannot take each
      // other's codes: every Greenhouse form shares one host.
      const code = await waitForVerificationCode(hostOf(page.url()), job.company);
      if (!code) {
        return {
          status: "needs_help",
          help_reason: "email_verification",
          filled,
          note:
            "The form was complete and submitted, and the portal asked for a security " +
            "code it emailed. The code did not arrive in the connected mailbox in time.",
        };
      }

      // One box per character is typed, not filled: each box takes one
      // keystroke and passes focus on.
      if (shape.max === 1) {
        // Focus it, do not click it. MongoDB's form is taller than its frame
        // and a click there has nothing on screen to aim at — it failed
        // quietly, the typing went nowhere, and an application that had been
        // submitted and had its code in hand was resubmitted with empty boxes.
        await box.evaluate((b) => b.focus()).catch(() => {});
        await page.keyboard.type(code, { delay: 70 });

        const row = await box.evaluateHandle((b) => b.parentElement).catch(() => null);
        const cells = (await row?.asElement()?.$$("input").catch(() => [])) ?? [];
        const read = async () =>
          (await Promise.all(cells.map((c) => c.inputValue().catch(() => "")))).join("");
        if ((await read()) !== code && cells.length >= code.length) {
          // The keystrokes did not land; put each character in its own box.
          for (let k = 0; k < code.length; k++) await cells[k].fill(code[k]).catch(() => {});
        }
        const got = await read();
        console.log(`    code in the boxes: ${got.length} of ${code.length} characters${got === code ? "" : " — does not match"}`);
      } else {
        await fillField(box, code, "security code");
      }

      const again = (await findSubmit(page, form)) ?? submit;
      if (!(await whenEnabled(again, 10_000))) {
        console.log("    typed the code, but the submit button stayed disabled");
      }
      await press(again).catch(() => {});
      await until(async () => {
        after = await bodyText();
        if (landed(after)) return true;
        return (confirmedBy = await confirmedElsewhere()) ? true : null;
      }, 25_000, 1000);
      console.log(`    entered the code and resubmitted${landed(after) || confirmedBy ? " — accepted" : " — no confirmation yet"}`);
      if (!landed(after) && !confirmedBy) {
        const now = await form
          .evaluate(() => {
            const t = (document.body?.innerText ?? "").toLowerCase();
            return {
              codePrompt: /security code|verification code/.test(t),
              rejected: /invalid|incorrect|expired|does not match|try again|not valid|wrong code/.test(t),
              thanks: /thank|received|submitted/.test(t),
              headings: Array.from(document.querySelectorAll("h1, h2, h3, [role=alert]"))
                .map((e) => (e.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 60))
                .filter(Boolean)
                .slice(0, 5),
              inputsLeft: document.querySelectorAll("input, select, textarea").length,
            };
          })
          .catch(() => null);
        console.log(`    what the form shows after the code: ${JSON.stringify(now)}`);
      }

      if (!landed(after) && !confirmedBy) {
        return {
          status: "needs_help",
          help_reason: "email_verification",
          filled,
          note:
            "The application was submitted and the emailed security code was entered, but the " +
            "portal did not confirm it" +
            (/invalid|incorrect|expired|does not match|try again/.test(after) ? " and says the code was not accepted." : "."),
        };
      }
    }

    if (landed(after)) return { status: "applied", filled };
    if (confirmedBy || (confirmedBy = await confirmedElsewhere())) {
      console.log(`    confirmed by ${confirmedBy}`);
      return { status: "applied", filled };
    }

    // Cast wider than [role=alert] alone. Greenhouse and Ashby mark a rejected
    // field with aria-invalid and render the message in their own class names,
    // so the original three selectors found nothing on the forms that failed —
    // which is how a rejected submission came back looking clean.
    let errors = (await freshNotices()).slice(0, 5);

    let invalid = await form
      .$$('[aria-invalid="true"]')
      .then((els) => els.length)
      .catch(() => 0);

    // Oracle says "1 out of 7 issues" and names one. Which boxes it marked,
    // by what they are, and the messages beside them — the form's wording
    // about a field, never what was typed into it.
    if (/\.oraclecloud\.com$/i.test(hostOf(page.url()) ?? "")) {
      const marked = await form
        .evaluate(() => {
          const ids = Array.from(document.querySelectorAll('[aria-invalid="true"]'))
            .map((c) => String(c.id || c.getAttribute("name") || c.tagName).replace(/\d+/g, "N").slice(0, 44));
          // Only the form's own sentence about a field, and the label of the
          // field it sits under. A tile summarising a job from the resume
          // also carries an error class, and this log is public.
          const SECTION = /experience|education|address|contact|licen[cs]e|certif|language|skill|question|disab|veteran|diversity|signature|document|attachment|profile|reference|preference|miscellaneous/i;
          const says = Array.from(document.querySelectorAll('[role=alert], [class*="error" i], [class*="invalid" i], [id*="error" i]'))
            .filter((e) => /^(this|the)\b[^.]{0,60}\b(required|invalid|not valid)\b/i.test((e.innerText ?? "").trim()))
            .map((e) => {
              let label = "";
              let section = "";
              for (let n = e, k = 0; n && k < 12; n = n.parentElement, k++) {
                if (!label) {
                  const l = n.querySelector?.("label, legend");
                  if (l) label = (l.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
                }
                if (!section) {
                  const h = n.querySelector?.("h2, h3");
                  const t = h ? (h.innerText ?? "").replace(/\s+/g, " ").trim() : "";
                  const m = t.match(SECTION);
                  if (m) section = m[0].toLowerCase();
                }
              }
              return `${section || "?"}: ${label || "no label"}`;
            });
          // What one marked question is built from: tags, roles and class
          // names only. The row that holds the message, then the rows after
          // it up to the next question.
          let shape = null;
          const first = Array.from(document.querySelectorAll('[role=alert], [class*="error" i], [class*="invalid" i], [id*="error" i]'))
            .find((e) => /^(this|the)\b[^.]{0,60}\b(required|invalid|not valid)\b/i.test((e.innerText ?? "").trim()));
          if (first) {
            const row = first.closest(".input-row") ?? first.parentElement;
            const scope = row?.parentElement ?? row;
            const sk = (c) =>
              `${c.tagName.toLowerCase()}${c.getAttribute("role") ? `[${c.getAttribute("role")}]` : ""}` +
              `${c.getAttribute("type") ? `:${c.getAttribute("type")}` : ""}` +
              `${typeof c.className === "string" && c.className ? `.${c.className.trim().split(/\s+/).slice(0, 2).join(".").slice(0, 40)}` : ""}` +
              `${c.getAttribute("aria-haspopup") ? "^" + c.getAttribute("aria-haspopup") : ""}` +
              `${c.id ? "#" + c.id.replace(/\d+/g, "N").slice(0, 24) : ""}`;
            shape = {
              message: sk(first),
              row: row ? sk(row) : null,
              inScope: Array.from(scope.querySelectorAll("*")).slice(0, 45).map(sk),
            };
          }
          return { ids: Array.from(new Set(ids)).slice(0, 14), says: Array.from(new Set(says)).slice(0, 14), shape };
        })
        .catch(() => null);
      console.log(`    oracle: the form marked ${JSON.stringify({ ids: marked?.ids, says: marked?.says })}`);
      // Oracle's own "Go to Next Issue" walks its list, and each stop is
      // something that can be put right: a question with neither pill
      // chosen (these are not in the page until the submit is refused), or
      // an entry imported from the resume that is missing its employer.
      // Put right what can be, then submit once more.
      await oracleProbe(form, "after the form refused");
      const fixed = await oracleRepair(page, form, profile, job, false, lookupSaved);
      await oracleProbe(form, "after the repairs");
      if (fixed > 0) {
        const again = await findSubmit(page, form);
        if (again) {
          await press(again);
          let then = "";
          await until(async () => {
            then = await bodyText();
            return landed(then) ? true : null;
          }, 25_000, 1000);
          if (landed(then)) {
            console.log(`    oracle: accepted after ${fixed} repair(s)`);
            return { status: "applied", filled: filled + fixed };
          }
          console.log(`    oracle: still refused after ${fixed} repair(s)`);
          {
            // In the form's own words: every message it is showing, once each.
            const says = await form
              .evaluate(() => {
                const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
                const out = [];
                for (const e of Array.from(document.querySelectorAll('[class*="validation" i], [class*="error" i], [role=alert]')).filter(shown)) {
                  const t = (e.innerText || "").replace(/\s+/g, " ").trim();
                  if (t && t.length < 130 && /required|valid|need to|must|at least|missing|select|enter/i.test(t) && !/^\(\d+ out of/.test(t) && !/issues that need|import/i.test(t) && !out.includes(t)) out.push(t);
                  if (out.length >= 14) break;
                }
                return out;
              })
              .catch(() => []);
            console.log(`    oracle: what the form says at the end: ${JSON.stringify(says)}`);
          }
          await oracleRepair(page, form, profile, job, true, lookupSaved);
          // Submit was pressed a second time: what the form says now is
          // what is weighed below, not what it said after the first press.
          // Read from before, a page slow to leave the form after a second
          // press that went through looked like the form still refusing on
          // its boxes; filed as refused, its press came off the record and
          // the posting could have been sent again.
          errors = (await freshNotices()).slice(0, 5);
          invalid = await form.$$('[aria-invalid="true"]').then((els) => els.length).catch(() => 0);
        }
      }
    }

    if (errors.length || invalid > invalidBefore) {
      // A complaint on a page the form has left is not the form refusing.
      // Submit was pressed and the boxes are gone: whatever the new page
      // says, the application may be with the employer, and an "error" is
      // offered again after the next change to this program, which is how
      // two Workday postings were submitted twice on 28 Nov. Filed as sent
      // and unconfirmed, which is never sent again from here.
      const boxesLeft = await form
        .$$eval("input:not([type=hidden]), textarea, select", (els) => els.length)
        .catch(() => -1);
      // The form refusing the press, and nothing else: still standing where
      // it was, with what it says about its own boxes. Anything else after a
      // press (a notice on a page that moved, "something went wrong" with no
      // box named) may be a submission that went, and is not offered again.
      const stayed = boxesLeft >= 3 && (() => {
        try {
          const a = new URL(page.url());
          const b = new URL(urlBefore);
          return a.host === b.host && a.pathname === b.pathname;
        } catch {
          return page.url() === urlBefore;
        }
      })();
      const onItsBoxes = invalid > invalidBefore || errors.some((t) => FIELD_REFUSAL.test(t));
      if (boxesLeft >= 3 && !(stayed && onItsBoxes)) {
        console.log(`    submitted; the form ${stayed ? "is still there" : "is on another address"} and what it said names none of its boxes (${errors.length} notice(s)); filed as unconfirmed, never as a refusal`);
        return {
          status: "needs_help",
          help_reason: "unconfirmed",
          filled,
          note:
            `Clicked submit after filling ${filled} fields; no confirmation followed, and what the page said ` +
            `does not name a box of the form${errors.length ? `: ${errors.slice(0, 2).join(" | ").slice(0, 120)}` : ""}. ` +
            "It may have gone through, so it is not sent again from here. Open it to check.",
        };
      }
      if (boxesLeft < 3) {
        const moved = (() => {
          try {
            const a = new URL(page.url());
            const b = new URL(urlBefore);
            return a.host !== b.host || a.pathname !== b.pathname;
          } catch {
            return page.url() !== urlBefore;
          }
        })();
        console.log(`    submitted, and the page then left the form (${moved ? "to another address" : "in place"}; ${Math.max(0, boxesLeft)} box(es) left; ${errors.length} notice(s) on it); filed as unconfirmed, never as a refusal`);
        return {
          status: "needs_help",
          help_reason: "unconfirmed",
          filled,
          note:
            `Clicked submit after filling ${filled} fields; the page then left the form ` +
            `${moved ? "for another address" : "in place"} with no confirmation` +
            `${errors.length ? ` and said: ${errors.slice(0, 2).join(" | ").slice(0, 120)}` : ""}. ` +
            "It may have gone through, so it is not sent again from here. Open it to check.",
        };
      }
      // Refused, with questions on the form that nothing on file answers:
      // the refusal is over those, and they are the person's to answer
      // (they are on the Answers page already). Filed as an error, they
      // were counted as this program's defect: an Oracle form refused over
      // two questions about the employer's own history with the applicant,
      // and a form refused over a county nothing on file gave (28 Nov).
      const open = [...new Set([...unknown.map((u) => String(u?.question ?? "")), ...unanswered.map(String)].map((q) => q.replace(/\s+/g, " ").trim()).filter((q) => q.length >= 3))];
      if (open.length && (!errors.length || errors.some((t) => /required|need to add|missing|please (enter|select|complete|answer)|must (be|have)|cannot be (blank|empty)/i.test(t)))) {
        console.log(`    the form refused it, and ${open.length} question(s) on it have no answer on file; set out for the person's answers`);
        return {
          status: "needs_help",
          help_reason: "incomplete",
          filled,
          formRefused: true,
          note:
            `Filled ${filled} fields and pressed Submit; the form refused it, and ${open.length} question(s) on it have no answer on file ` +
            `(they are on the Answers page). Stopped on: ${open.slice(0, 3).map((q) => q.replace(/[;|[\]]/g, ",").slice(0, 90)).join("; ")}` +
            `${errors.length ? ` | the form said: ${errors[0].slice(0, 90)}` : ""}`,
        };
      }
      return {
        status: "needs_help",
        help_reason: "error",
        formRefused: true,
        note: (errors.length
          ? errors.join(" | ")
          : `${invalid - invalidBefore} field(s) rejected by the form`
        ).slice(0, 300),
      };
    }

    // No confirmation, and no error anyone can read. This used to return
    // "applied" with the doubt written into a note nobody reads — so four
    // submissions were counted as sent when sixty days of inbox later showed
    // not one receipt for any of them. An application is claimed only on
    // evidence; without it the honest answer is that nobody knows.
    if (await visibleCaptcha(page)) {
      // The check came up after the press (Ashby, 30 Nov: 7 of 7). Whether
      // the application went with it is not known from the page, so it is
      // sent and unconfirmed, held, never sent again (settleAfterPress).
      // What left the browser since the press (leftafter.mjs) is said in
      // the note, as evidence for whoever settles it.
      const seenCheck = (await captchaSeen(page).catch(() => null)) ?? "a check";
      const at = SUBMIT.pressedAt.get(job.id);
      const counts = at ? LEAVING.get(job.id)?.since(at) : null;
      console.log(`    after the press the portal put up its own human check (${seenCheck}); what left the browser since, by kind: ${JSON.stringify(counts)}`);
      return {
        status: "needs_help",
        help_reason: "captcha",
        filled,
        note:
          `Filled ${filled} fields and pressed submit; the portal answered with a captcha challenge (${seenCheck}).` +
          (counts ? (nothingLeft(counts) ? " Nothing that could carry the application left the browser after the press." : counts.out + counts.sockets > 0 ? ` ${counts.out + counts.sockets} request(s) left the browser after the press.` : "") : ""),
      };
    }

    const stillOnForm = await form
      .$$("input, textarea, select")
      .then((els) => els.length >= 3)
      .catch(() => false);

    // Every ambiguous submit so far has been settled by reading what the page
    // said, and the note never carried it. Headings only: the body text of a
    // careers page is long, and this log is public.
    const said = await form
      .evaluate(() =>
        Array.from(document.querySelectorAll("h1, h2, h3, [role=alert], [role=status]"))
          .map((e) => (e.innerText ?? "").replace(/\s+/g, " ").trim())
          .filter((t) => t && t.length < 120)
          .slice(0, 6),
      )
      .catch(() => []);
    console.log(`    submitted but unconfirmed; page says: ${JSON.stringify(said)}`);
    // And what it objects to, field by field: the message and the label of
    // the box it sits beside. The form's own wording about a field, never
    // what was typed into it.
    {
      const objections = await form
        .evaluate(() => {
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const out = [];
          for (const e of Array.from(document.querySelectorAll('[class*="error" i], [class*="invalid" i], [role=alert], [aria-invalid="true"]')).filter(vis)) {
            let t = (e.innerText || "").replace(/\s+/g, " ").trim();
            let label = "";
            const box = e.matches("input, select, textarea") ? e : e.querySelector("input, select, textarea");
            const near = box ?? e;
            const row = near.closest("tr, .rcmFormElement, .formRow, [class*=field i], li, div");
            const l = (box?.id && document.querySelector(`label[for="${CSS.escape(box.id)}"]`)) || row?.querySelector("label");
            if (l) label = (l.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60);
            if (e.matches("input, select, textarea")) t = "marked invalid";
            if (!t || t.length > 140) continue;
            const line = label && !t.includes(label) ? `${label}: ${t}` : t;
            if (!out.includes(line)) out.push(line);
            if (out.length >= 14) break;
          }
          return out;
        })
        .catch(() => []);
      if (objections.length) console.log(`    the form objects to: ${JSON.stringify(objections)}`);
    }

    // Ask the form why it did not go.
    //
    // A complete form, submit clicked, and then nothing at all: no
    // confirmation, no error, no navigation. That is what the BROWSER
    // refusing looks like. The completeness check here excuses a field when a
    // react-select value sits beside it, which is right for knowing whether a
    // person answered it — but checkValidity() does not accept that
    // reasoning, and a required control the browser still considers empty
    // blocks a native submit silently, showing only its own bubble.
    //
    // So let the form name its own invalid controls, and say what was
    // clicked, since "clicked submit" has never been checked against what the
    // element actually was. Three theories about this field cost three rounds;
    // asking cost one.
    // `form` is a FRAME, so evaluate() receives no element — the first version
    // of this took one as its argument and threw on every call, which is why
    // the verdict read null. Reach the form through the frame's document.
    const why = await form
      .evaluate(() => {
        const el = document.querySelector("form") ?? document.body;
        const bad = Array.from(el.querySelectorAll("input, select, textarea"))
          .filter((c) => typeof c.checkValidity === "function" && !c.checkValidity())
          .slice(0, 6)
          .map((c) => ({
            name: c.getAttribute("name") || c.id || c.tagName,
            type: c.getAttribute("type"),
            required: c.required === true || c.getAttribute("aria-required") === "true",
            empty: !String(c.value ?? "").trim(),
            says: String(c.validationMessage ?? "").slice(0, 60),
          }));
        return {
          formValid: typeof el.checkValidity === "function" ? el.checkValidity() : null,
          invalid: bad,
        };
      })
      .catch(() => null);
    console.log(`    the form's own verdict: ${JSON.stringify(why)}`);

    // What the form says now, as presence rather than text.
    //
    // This log is public and the page at this moment holds the name, email
    // and address that were just typed into it. So: does it contain each of
    // the phrases that would explain the outcome, and how much of the form is
    // still standing — never the words themselves.
    const shows = await form
      .evaluate(() => {
        const t = (document.body?.innerText ?? "").toLowerCase();
        const has = (re) => re.test(t);
        return {
          securityCode: has(/security code|verification code|enter the code/),
          resubmit: has(/resubmit/),
          thanks: has(/thank you|thanks for applying|application (received|submitted)/),
          errorWord: has(/\berror\b|went wrong|try again|could not|unable to/),
          requiredWord: has(/required|cannot be blank|please (complete|fill|select)/),
          inputsLeft: document.querySelectorAll("input, select, textarea").length,
          chars: t.length,
        };
      })
      .catch(() => null);
    console.log(`    what the form shows now: ${JSON.stringify(shows)}`);

    const clicked = await submit
      .evaluate((b) => ({
        tag: b.tagName,
        type: b.getAttribute("type"),
        text: (b.innerText ?? b.value ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
        disabled: b.disabled === true || b.getAttribute("aria-disabled") === "true",
        inForm: !!b.closest("form"),
      }))
      .catch(() => null);
    console.log(`    what was clicked: ${JSON.stringify(clicked)}`);
    // What left the browser after the press, by kind (leftafter.mjs): the
    // evidence that settles a held posting later — a request that went out,
    // or none. Said only; the posting stays sent and unconfirmed either way.
    const leftCounts = SUBMIT.pressedAt.get(job.id) ? LEAVING.get(job.id)?.since(SUBMIT.pressedAt.get(job.id)) : null;
    if (leftCounts) console.log(`    what left the browser after the press, by kind: ${JSON.stringify(leftCounts)}`);

    return {
      status: "needs_help",
      help_reason: "unconfirmed",
      filled,
      note:
        `Clicked submit after filling ${filled} fields, but nothing confirmed it. ` +
        (leftCounts ? (nothingLeft(leftCounts) ? "Nothing that could carry it left the browser after the press. " : leftCounts.out + leftCounts.sockets > 0 ? `${leftCounts.out + leftCounts.sockets} request(s) left the browser after the press. ` : "") : "") +
        `${stillOnForm ? "The form is still on screen" : "The form is gone"}; ` +
        `${page.url() === urlBefore ? "the page did not navigate" : "the page navigated"}. ` +
        // What the page itself showed at that moment, as counts and yes/no:
        // it is on the record so that the next reading of these stops says
        // whether they went or were refused, without a log being found.
        `The form's own check ${why?.formValid === false ? `fails on ${why.invalid?.length ?? 0} field(s), ${(why.invalid ?? []).filter((x) => x.required && x.empty).length} of them required and empty` : why?.formValid === true ? "passes" : "could not be asked"}; ` +
        `the page ${shows?.requiredWord ? "says something is required" : "does not say anything is required"}, ${shows?.errorWord ? "shows an error" : "shows no error"}${shows?.securityCode ? ", and asks for a code" : ""}; ${shows?.inputsLeft ?? "?"} field(s) left on it. ` +
        `Open it and finish by hand if it did not go through.`,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Store an answer the model wrote, so the next form reuses it instead of
 * spending another call.
 *
 * Only ever called for answers `generateAnswer` marked cacheable, and written
 * with confirmed=false so it stays clearly machine-written: a human-confirmed
 * answer must always win over this.
 */
async function saveGeneratedAnswer(question, answer, fieldType) {
  used(fieldType === "choice" ? "list pick kept for next time" : "written answer kept for next time");
  const key = String(question).toLowerCase()
    .replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (key.length < 4) return;
  await db("answers", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{
      q_key: key,
      question: String(question).slice(0, 300),
      answer,
      field_type: fieldType ?? "longtext",
      confirmed: false,
      reusable: true,
      generated: true,
      // When it was written: a question answered again is fresh again
      // (merge-duplicates keeps the first created_at otherwise).
      created_at: new Date().toISOString(),
    }]),
  }).catch(() => {});
}

/**
 * The Answers page, gone through before each round.
 *
 * Questions pile up there from every form that asked something nothing could
 * answer at the time. Since then the profile has gained facts and the rules
 * have learned wordings, so many of those questions now answer themselves —
 * and some were never questions at all: a passcode box, a name suffix, a
 * label with the page's own plumbing in it.
 *
 * So each waiting question is put to the same rules an application would
 * use. One that now has an answer is given it and filed as answered, where
 * the owner can still change it. One that should never have been asked is
 * removed. Anything else stays for the owner. Where the form offered its own
 * list of options, the answer has to be one of them or it is left alone.
 */
/**
 * Labels that reached the owner's page and are not questions for a person.
 *
 * Sixty-four were left on the page after everything answerable was answered,
 * and most were the form's own plumbing: one digit of an emailed code, a
 * field known only by its serial number, the boxes of a job-history or
 * education block that the resume fills, "if yes, provide details" under a
 * question answered no. Nobody can answer those from a list, and nothing
 * here would use the answer.
 */
const NOT_A_QUESTION =
  /verification code|\bpin-code\b|^primaryquestionnaire--|^select one required [0-9a-f]{16,}|^(month|year)\b[^?]*datesection|^(company|role description|degree(\s*\/\s*certificate)?|middle name|county|overall result|phone device type)\b(?![^?]*\?)|^state\s+(state|select|province)\b|^if (yes|no|so|applicable),? |^other agency\b|^please (select as appropriate|of the below options)|^note to california residents/i;

/**
 * Whether the database says who said each answer (answers.provenance,
 * migration 20261129110000). Asked once a run; until it does, answers are
 * read and written as before.
 */
let PROVENANCE = null;
const provenanceKnown = () => (PROVENANCE ??= db("answers?select=provenance&limit=1").then(() => true).catch(() => false));

async function refreshAnswers(profile) {
  const flat = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  // Each write below says who it is (a rule's or an assumption), so the
  // database never takes it for the person's; and what the person said is
  // never changed or put back to waiting here.
  const known = await provenanceKnown();
  const notTheirs = known ? "&or=(provenance.is.null,provenance.neq.person)" : "";
  // Answers already saved that the profile now says otherwise: a link that
  // was changed, a citizenship that was set. The profile is where those
  // live, and a saved answer is looked at before the profile on a form, so
  // a stale one would go on being typed.
  let brought = 0;
  {
    const kept = await db(`answers?confirmed=eq.true&or=(question.ilike.*citizen*,question.ilike.*linkedin*,question.ilike.*github*,question.ilike.*portfolio*,question.ilike.*website*)&select=id,question,answer,options${known ? ",provenance" : ""}&limit=300`).catch(() => null);
    for (const row of kept ?? []) {
      // The person's own answer stays as they said it.
      if (row.provenance === "person") continue;
      let want = fromProfile(row.question, profile);
      if (!want) continue;
      const options = Array.isArray(row.options) ? row.options.map(String).filter(Boolean) : [];
      if (options.length) {
        const hit = options.find((o) => flat(o) === flat(want)) ?? (/^none\b/i.test(want) ? options.find((o) => /^none\b/i.test(o.trim())) : options.find((o) => flat(o).startsWith(`${flat(want)} `)));
        if (!hit) continue;
        want = hit;
      }
      if (flat(row.answer) === flat(want)) continue;
      await db(`answers?id=eq.${row.id}${notTheirs}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ answer: want, ...(known ? { provenance: "rule" } : {}) }) }).then(() => brought++).catch(() => {});
    }
  }
  // Answers this pass once assumed for a question only the person can
  // answer (another country's work rights, two questions in one, an
  // availability, a physical requirement, a licence): saved confirmed and
  // marked generated, so they were used on every form after as if the
  // person had said them. They are put back to waiting, their wording kept,
  // and the person is asked. Nothing is deleted; what the person saved
  // themselves (generated false) is never touched.
  {
    const assumedRows = (await allRows(db, `answers?confirmed=eq.true&generated=eq.true&select=id,question,q_key${known ? ",provenance" : ""}&order=id.asc`, 4000).catch(() => [])) ?? [];
    const back = assumedRows.filter((a) => machineAssumed(a) && personOnly(a.question || a.q_key)).map((a) => a.id);
    let undone = 0;
    for (let i = 0; i < back.length; i += 50) {
      const ok = await db(`answers?id=in.(${back.slice(i, i + 50).join(",")})${notTheirs}&generated=eq.true`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ confirmed: false }) }).then(() => true).catch(() => false);
      if (!ok) break;
      undone += back.slice(i, i + 50).length;
    }
    if (assumedRows.length) console.log(`Answers page: ${assumedRows.length} answer(s) once assumed by the rules; ${undone} of them to questions only the person can answer, put back to waiting for the person (wording kept, nothing deleted).`);
    if (undone) used("assumed answer to a question only the person can answer, no longer used", undone);
  }
  // Not the questions about the person themselves (candidate.mjs): those
  // are theirs alone to answer, never the rules' and never the model's.
  let rows = await db("answers?confirmed=eq.false&question=not.ilike.About%20you:*&select=id,question,options,answer&limit=500").catch(() => null);
  // The same question in several writings waits once, and the one whose
  // answer would unblock the most stopped applications is named first
  // (normalize.mjs groupWaiting).
  const unblocks = new Map();
  let merged = 0;
  if (rows?.length) {
    const stopped = await allRows(db, "jobs?status=eq.needs_help&help_reason=eq.incomplete&select=last_error&order=id.asc", 2000).catch(() => []);
    const groups = groupWaiting(rows, stopped);
    const extra = new Set();
    for (const g of groups) {
      unblocks.set(g.keep.id, g.unblocks);
      for (const id of g.extra) {
        const ok = await db(`answers?id=eq.${id}&confirmed=eq.false&or=(answer.is.null,answer.eq.)`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).then(() => true).catch(() => false);
        if (ok) { extra.add(id); merged++; }
      }
    }
    if (merged) { rows = rows.filter((r) => !extra.has(r.id)); used("waiting question that was another writing of one already waiting, merged", merged); }
  }
  if (!rows?.length) {
    if (brought) {
      console.log(`Answers page: ${brought} saved answer(s) brought in line with the profile.`);
      requeueForAnswers();
    }
    return;
  }
  const NEVER = /social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b|^pass(code|word)\b|^(prefix|suffix|title|salutation)\b/i;
  // What is already answered, by the question however it is written: a
  // question waiting here that is one of those in another writing has its
  // answer already (normalize.mjs), and does not wait for the person again.
  const onFile = answerIndex(
    (await allRows(db, "answers?confirmed=eq.true&select=question,answer&order=id.asc", 8000).catch(() => [])).map((r) => ({ q_key: r.question, answer: r.answer })),
  );
  let answered = 0;
  let removed = 0;
  let modelAsked = 0;
  let modelFailed = 0;
  const tallyHow = { rules: 0, declined: 0, assumed: 0, read: 0, writtenEachTime: 0 };
  const leftKinds = {};
  const leftSaid = [];
  // What follows once an answer is known, or known not to be there.
  const settle = async (row, plain, options, want, assumed) => {
    // An open question — "why do you want to work here?" — is written
    // afresh on every application, against that posting, by the same
    // writer this asks here. Where that writer has an answer to give, the
    // question is not one for the owner and comes off their page; a saved
    // general answer would only be a worse one than the form gets anyway.
    if (!want && !options.length) {
      const drafted = composeAnswer({ question: plain, job: null, resume: profile?.resume_text, profile });
      if (drafted) {
        await db(`answers?id=eq.${row.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        removed++;
        tallyHow.writtenEachTime++;
        return;
      }
    }
    if (!want) {
      leftSaid.push({ n: unblocks.get(row.id) ?? 0, line: `${options.length ? `[${options.length}] ` : ""}${plain.slice(0, 70)}` });
      const kind = /disabilit|veteran|\brace\b|ethnic|hispanic|gender|\bsex\b|orientation/i.test(plain) ? "about the person, no decline offered"
        : /sponsorship|\bvisa\b|authori[sz]ed to work/i.test(plain) ? "work status"
        : /salary|compensation|pay\b|rate\b/i.test(plain) ? "pay"
        : options.length ? `a list of ${options.length > 10 ? "many" : "a few"}` : plain.length > 80 ? "a long open question" : "a short open question";
      leftKinds[kind] = (leftKinds[kind] ?? 0) + 1;
      return;
    }
    await db(`answers?id=eq.${row.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ answer: want, confirmed: true, ...(assumed ? { generated: true } : {}), ...(known ? { provenance: assumed ? "assumed" : "rule" } : {}) }),
    });
    answered++;
  };
  // Lists the model may choose from, put to it together (chooseOptions).
  const forModel = [];
  for (const row of rows) {
    const q = String(row.question ?? "").trim();
    try {
      if (!q || NEVER.test(q) || NOT_A_QUESTION.test(q)) {
        await db(`answers?id=eq.${row.id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        removed++;
        continue;
      }
      // The form's own words, without the plumbing some portals put in a
      // label ("no selection 155:_input").
      const plain = q.replace(/\bno selection\b/gi, " ").replace(/\b\d+:_?[a-z]*input\b/gi, " ").replace(/\s+/g, " ").trim();
      const options = Array.isArray(row.options) ? row.options.map(String).filter(Boolean) : [];
      // The list's own line for an answer, or the answer itself where the
      // question came with no list. Null where the list has no such line:
      // a Yes or a No only where one plain line says it (options.mjs), so
      // "Yes" is never "Yes, I am authorized to work in Canada" for being
      // the first line that starts with the word.
      const fit = (v) => {
        if (v === null || v === undefined || String(v).trim() === "") return null;
        const t = String(v).trim();
        if (!options.length) return t;
        const w = flat(t);
        const meant = fitAnswer(t, options, plain);
        if (meant || /^(yes|no|y|n|true|false)$/.test(w)) return meant;
        return (
          options.find((o) => flat(o).startsWith(`${w} `) || w.startsWith(`${flat(o)} `)) ??
          (/^none\b/.test(w) ? options.find((o) => /^none\b/i.test(o.trim())) : undefined) ??
          null
        );
      };
      let assumed = false;
      let onlyThem = false;
      let want = fit(fromProfile(plain, profile) ?? answerQuestion(plain, profile) ?? livesInListedState(plain, profile));
      if (!want) {
        const same = fit(onFile.find(plain));
        if (same) { want = same; tallyHow.sameQuestionAlreadyAnswered = (tallyHow.sameQuestionAlreadyAnswered ?? 0) + 1; used("answer kept from before, used for the same question written another way"); }
      }
      // What the list's own lines mean against the record: years in a
      // range, the level of education, how the posting was found, the
      // United States' work rights in this list's words (options.mjs).
      if (!want && options.length) {
        const read = chooseKnown({ question: plain, options, profile, facts: { degree: highestDegree(profile?.resume_text ?? "") }, know: knowCtx(profile) });
        if (read.pick) { want = read.pick; tallyHow.meaning = (tallyHow.meaning ?? 0) + 1; }
        else if (read.route === "person") onlyThem = true;
      }
      // Nothing on file says. The owner's instruction is that no question
      // waits for them, so the same ladder a live form climbs is climbed
      // here: who the applicant is, is declined in the list's own words and
      // never guessed; a yes or a no comes from the resume and from what
      // applying already claims; and a list is read against the resume by
      // the model, whose reply counts only if it is one of the list's lines.
      // A question only the person can answer is left for them.
      if (!want) {
        const aboutThem = /disabilit|veteran|\brace\b|racial|ethnic|hispanic|latin[oax]|gender|\bsex\b|pronoun|orientation|lgbt|transgender|person of colou?r|identify as/i.test(plain);
        if (aboutThem) {
          // Declined for the person only while that is still chosen for everybody (intel.mjs).
          want = DECLINE_BY_DEFAULT ? options.find((o) => SELF_ID_DECLINE.test(o)) ?? null : null;
          if (want) tallyHow.declined++;
        } else if (!onlyThem) {
          want = fit(lastResort(plain, profile, null));
          if (want) { assumed = true; tallyHow.assumed++; }
          else if (options.length && options.length <= 40 && !NEVER_INFER.test(plain) && process.env.GEMINI_API_KEY && profile?.resume_text && modelAsked + forModel.length < 80 && modelFailed < 3) {
            forModel.push({ row, plain, options });
            continue;
          }
        }
      } else tallyHow.rules++;
      await settle(row, plain, options, want, assumed);
    } catch {
      /* one row must not stop the rest */
    }
  }
  // The lists left for the model, several to a call.
  for (let at = 0; at < forModel.length; at += 8) {
    const part = forModel.slice(at, at + 8);
    let replies = part.map(() => null);
    if (modelFailed < 3 && !modelSpent()) {
      modelAsked += part.length;
      used("model asked to pick from a list", part.length);
      used("model call for list picks");
      replies = await chooseOptions({ items: part.map((x) => ({ question: x.plain, options: x.options })), resume: profile.resume_text, apiKey: process.env.GEMINI_API_KEY }).catch(() => { modelFailed++; return part.map(() => null); });
    }
    for (let j = 0; j < part.length; j++) {
      const { row, plain, options } = part[j];
      try {
        const reply = replies[j];
        const want = reply ? options.find((o) => norm(o) === norm(reply)) ?? null : null;
        if (want) tallyHow.read++;
        await settle(row, plain, options, want, Boolean(want));
      } catch {
        /* one row must not stop the rest */
      }
    }
  }
  console.log(`Answers page: ${rows.length + merged} question(s) were waiting; ${merged} merged into the same question written another way, ${answered} answered from the profile and the rules, ${removed} removed (never askable, or written afresh on each application), ${rows.length - answered - removed} left for the owner${brought ? `; ${brought} saved answer(s) brought in line with the profile` : ""}.`);
  console.log(`Answers page: how they were answered ${JSON.stringify(tallyHow)}; the model was asked ${modelAsked} time(s), failed ${modelFailed}; what is left ${JSON.stringify(leftKinds)}`);
  // Most unblocking first: the answer the person gives first should be the
  // one that lets the most stopped applications go.
  leftSaid.sort((x, y) => y.n - x.n);
  const blocking = leftSaid.filter((x) => x.n > 0);
  console.log(`Answers page: of those left, ${blocking.length} are named in ${blocking.reduce((t, x) => t + x.n, 0)} stopped application(s)' notes; the rest stopped nothing on record.`);
  for (const x of leftSaid.slice(0, 70)) console.log(`    still waiting${x.n ? ` (stops ${x.n})` : ""}: ${x.line}`);
  // A run made only to go through the answers follows a change — to the
  // profile, or to how forms are answered — and either is a reason to offer
  // the stalled applications again, whether or not this page gained an answer.
  if (answered || brought || process.env.ANSWERS_ONLY === "true") requeueForAnswers();
}

/**
 * An answer that arrived is an application that can now be finished, but
 * only where it was the last thing missing. The database does that itself
 * (migration 20261129050000: a confirmed answer saved, or a profile fact
 * changed, sends back exactly the postings of that person whose every
 * outstanding question is now settled). This used to send back every
 * incomplete posting, up to 200, whenever any answer was filled in here;
 * those that were still missing something only stopped again.
 */
function requeueForAnswers() {
  console.log("Answers page: postings waiting on these answers are sent back by the database, each only once nothing it waits on is left.");
}

async function recordUnknowns(all) {
  // Never asked, because never answered by this system: any part of a social
  // security number, a date of birth. Nor the honorific and the name suffix,
  // which are left alone on every form.
  const unknowns = (all ?? []).filter(
    (u) =>
      !/social security|\bssn\b|date of birth|birth ?date|birthday|\bdob\b/i.test(String(u?.question ?? "")) &&
      !/^(prefix|suffix|title|salutation)\b/i.test(String(u?.question ?? "").trim()) &&
      // A passcode or a password is the portal's business, not a question.
      !/^pass(code|word)\b/i.test(String(u?.question ?? "").trim()),
  ).filter(
    // Nor the form's own plumbing, which nobody can answer from a list.
    (u) => !NOT_A_QUESTION.test(String(u?.question ?? "").trim()),
  );
  // Say what is being handed to the panel.
  //
  // Every employer adds its own questions — "please select all the languages
  // you speak fluently" — and no profile field will ever cover them all. The
  // answers page is how that long tail closes: asked once, reused on every
  // application after. But a question that never reaches the table is a
  // question nobody can answer, and there has been no way to tell the two
  // apart from a run log.
  if (unknowns.length) used(Q_PERSON, unknowns.length);
  if (unknowns.length) {
    console.log(
      `    asking the panel about ${unknowns.length}: ` +
        JSON.stringify(unknowns.slice(0, 5).map((u) => String(u.question).slice(0, 44))),
    );
  }
  for (const u of unknowns.slice(0, 12)) {
    const key = String(u.question).toLowerCase()
      .replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    if (key.length < 4) continue;

    const row = {
      q_key: key,
      question: String(u.question).slice(0, 300),
      answer: "",
      field_type: u.type ?? "text",
      confirmed: false,
    };

    // The choices the employer offered, so the panel can show them as
    // buttons instead of a text box. Typing an answer into a text box is
    // guessing at a spelling: this questionnaire offers "Bachelor's Degree"
    // with a curly apostrophe, and a typed straight one would miss in
    // silence, leaving someone sure they had answered it.
    const options = (u.options ?? []).filter(Boolean).slice(0, 40);

    const post = (body) =>
      db("answers", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify([body]),
      });

    if (options.length) {
      // Until the column exists the insert fails as a whole, which would
      // lose the question entirely — so fall back rather than drop it.
      const ok = await post({ ...row, options }).then(() => true).catch(() => false);
      if (ok) continue;
    }
    await post(row).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
const main = async () => {
  const [profileRow] = await db("profile?id=eq.1&select=*");
  // A test account's round goes to the test sites only (testfence.mjs); one-way.
  holdToFixtures(fenceFor({ profileEmail: profileRow?.email }));
  {
    // The person's employment-type choices, once a run (employment.mjs): none chosen, nothing filtered.
    const [c] = (await db("search_config?select=employment_types,employment_unknown&limit=1").catch(() => null)) ?? [];
    EMPLOYMENT_WANT = { types: c?.employment_types ?? null, unknown: c?.employment_unknown !== false };
  }
  // From here on nothing this run prints can carry the owner's name, email,
  // phone, street, or the employers and schools on their resume.
  try {
    guardLogs(profileRow, structureResume(profileRow?.resume_text, profileRow ?? {}));
  } catch {
    guardLogs(profileRow);
  }
  if (profileRow) console.log(`profile shape: ${JSON.stringify(profileShape(profileRow))}`);
  if (!profileRow?.email || !profileRow?.full_name) {
    console.error("Profile incomplete — set your name and email in the panel.");
    process.exit(1);
  }

  // Whether the switch below is read again before each claim (see worker()).
  let AUTOPILOT_WATCHED = false;
  // --- is unattended applying switched on? ---------------------------------
  // A scheduled run sets RESPECT_AUTOPILOT and carries no dry_run of its own.
  // It submits only if the panel says so. Four real applications once went
  // out because a YAML default said false and nobody had been asked.
  //
  // And for anybody but the owner, always: a run the owner starts by hand to
  // try something is the owner's own decision about the owner's own
  // applications. It was also going down the line and filling forms, ready
  // to submit, for a person whose autopilot was off.
  if (process.env.RESPECT_AUTOPILOT === "true" || process.env.AP_ACT_AS) {
    // A rehearsal, started by hand, on the boards that ask for no account
    // and mail nothing until a form is sent: forms are filled and read, and
    // nothing is submitted, so what would stop this person's applications
    // can be seen without their switch being touched.
    const rehearsal = DRY_RUN && process.env.RESPECT_AUTOPILOT !== "true" && /^(greenhouse|ashby|lever)$/.test(String(process.env.ATS_ONLY ?? ""));
    if (profileRow.autopilot !== true && rehearsal) {
      console.log("Autopilot is off — this is a rehearsal: forms are filled and nothing is sent.");
    } else if (profileRow.autopilot !== true) {
      // The checkbox is on the DASHBOARD, under "autopilot", and reads
      // "apply automatically every 3 hours". This said Settings, which is
      // where it is not, and sent someone looking for it twice.
      console.log(
        "Autopilot is off — nothing will be applied to. The switch is on the " +
          "dashboard, under autopilot: \"apply automatically every 3 hours\".",
      );
      process.exit(0);
    }
    if (profileRow.autopilot === true) {
      // A run started by hand without "submit" is a rehearsal for everybody
      // it reaches. It was sending for any other person whose autopilot was
      // on, whatever the run had been asked for: only a timed round, or a
      // run told to submit, sends for them.
      if (DRY_RUN && process.env.RESPECT_AUTOPILOT !== "true") {
        console.log("Autopilot is on; this run was started by hand as a rehearsal, so forms are filled and nothing is sent.");
      } else {
        DRY_RUN = false;
      }
      AUTOPILOT_WATCHED = true;
      console.log("Autopilot is on.");
    }
  }
  // The switch is asked again right before every final Submit, too.
  SUBMIT.watched = AUTOPILOT_WATCHED;
  // A trial of the fall-back reader (apply.yml's agent_trial): this run's
  // own, said once here, with what bounds it.
  {
    const cap = trialCap(process.env.AGENT_TRIAL);
    if (cap) {
      const mine = !process.env.AP_ACT_AS || process.env.AGENT_TRIAL_PEOPLE === "everyone";
      const timed = process.env.RESPECT_AUTOPILOT === "true";
      console.log(`fall-back reader trial: at most ${cap} posting(s) in this run${timed ? "; not in a timed round, so none here" : mine ? "" : "; in the owner's own round only, so none in this one"}${DRY_RUN ? " (a rehearsal: filled, never sent)" : ""}`);
      if (mine && !timed) used(COUNTED.trialCap, cap);
    }
  }
  // Whether the record has a place for the press (migration 20261129090000):
  // without it, the mark is help_reason 'submitting' on the row in hand.
  SUBMIT.column = await db("jobs?select=submitted_at&limit=1").then(() => true, () => false);
  REOFFER_COLUMN.on = await db("jobs?select=reoffered_for,reoffered_at&limit=1").then(() => true, () => false);

  // --- how many may still go out today -------------------------------------
  // daily_cap existed and nothing read it. MAX_JOBS is per RUN, so eight
  // scheduled runs of 25 is 200 a day whatever the cap says — a cap nobody
  // enforces is worse than none, because it reads like a safety net.
  const [cfgRow] = (await db("search_config?id=eq.1&select=daily_cap,radius_miles,auto_apply_score")) ?? [];
  // The person's own bar, for the fast lane (fastlane.mjs): read, never changed.
  const FAST_BAR = cfgRow?.auto_apply_score ?? null;
  PERSON.bar = FAST_BAR;
  if (FRESH_ONLY) console.log("a fresh-only round: postings put up in the last 48 hours and scored at or above this person's bar.");
  // The commuting radius, enforced here as well as in discovery.
  //
  // An application went to Carvana for "Operations Manager - Buffalo (2nd
  // shift)", about 350 miles from a search set to 25. Discovery measures
  // distance, but when a lookup has not finished it keeps the posting to be
  // measured on a later run — and nothing stopped it being scored, queued
  // and applied to in the meantime. This is the last place a job passes
  // before it becomes a real application, so the radius is checked here:
  // remote, or measured and inside it. A posting nobody has measured yet is
  // left alone until it has been.
  // The owner's rule, built in rather than configurable: only postings from
  // the last two weeks are applied to.
  const FRESH_SINCE = new Date(Date.now() - FRESH_DAYS * 86_400_000).toISOString().slice(0, 19) + "Z";

  // What waited in the queue until it went stale is taken out of it. Nothing
  // older than the freshness rule is ever picked up, so these sat there
  // being counted as ready: a hundred and seven "ready" on one system of
  // which five could be applied to.
  // A posting a run had in hand when the run stopped — killed at its time
  // limit, or by the runner — stays "being applied to" for ever: no later
  // run takes it, the person never sees it, and the same role at that
  // employer is passed over as "in another run's hands". Four of one week's
  // qualified postings were sitting like that. Whether the form was sent
  // before the run died is not known, so it is not sent again from here: it
  // is put in front of the person, said as what it is.
  // Those whose Submit was pressed (the mark written before every press,
  // submitgate.mjs) are set out as sent and unconfirmed: they may be with
  // the employer, and are never sent again. Where the database keeps that
  // mark, the rest were never pressed and go back to the queue (their
  // attempt counted); without it, they are interrupted, as before.
  try {
    const stale = new Date(Date.now() - 90 * 60_000).toISOString();
    const leftAt = `jobs?status=eq.applying&updated_at=lt.${encodeURIComponent(stale)}`;
    const pressedOnes = SUBMIT.column ? `or=(help_reason.eq.${PRESSING},submitted_at.not.is.null)` : `help_reason=eq.${PRESSING}`;
    const setOut = (filter, row) =>
      db(`${leftAt}&${filter}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ ...leftInHand(row, { markKept: Boolean(SUBMIT.column) }), updated_at: new Date().toISOString() }),
      });
    const pressedLeft = (await setOut(pressedOnes, { help_reason: PRESSING })) ?? [];
    if (pressedLeft.length) { console.log(`left in hand by a run that stopped after its Submit was pressed, now set out as sent and unconfirmed: ${pressedLeft.length}`); used("posting left in hand by a stopped run after its Submit was pressed, set out as unconfirmed", pressedLeft.length); }
    const left = (await setOut(SUBMIT.column ? `submitted_at=is.null&or=(help_reason.is.null,help_reason.neq.${PRESSING})` : `or=(help_reason.is.null,help_reason.neq.${PRESSING})`, {})) ?? [];
    if (left?.length) {
      if (SUBMIT.column) { console.log(`left in hand by a run that stopped before any Submit was pressed (none on record), offered again: ${left.length}`); used("posting left in hand by a stopped run before any press, offered again", left.length); }
      else { console.log(`left in hand by a run that stopped, now set out for a look by hand: ${left.length}`); used("posting left in hand by a stopped run, set out", left.length); }
    }
  } catch { /* the queue is as it was */ }
  // SmartRecruiters put a human check in front of every application opened
  // from here on 27 Nov: four employers out of four, an empty page and the
  // check's frame. Its postings are set out for the person without being
  // opened only while that is still what an opened posting meets: the rule
  // stands on an observation from the last week (walls.mjs). With none, one
  // posting is opened this round as a probe and the rest are held; and if
  // one has gone through since, the postings set out unopened are offered
  // again (none of them was ever submitted).
  try {
    const SR_SEEN = "or=(last_error.like.This%20portal%20asks*,last_error.like.human%20check:*,last_error.like.Filled*captcha*)";
    const seen = (await db(`jobs?ats=eq.smartrecruiters&help_reason=eq.captcha&${SR_SEEN}&select=id,updated_at&order=updated_at.desc&limit=50`).catch(() => null)) ?? [];
    const [went] = (await db("jobs?ats=eq.smartrecruiters&status=in.(applied,interview,offer,rejected)&select=applied_at&order=applied_at.desc.nullslast&limit=1").catch(() => null)) ?? [];
    // When the check was met, from the event log (job_events): the moment the
    // opened posting was set out, which no later write to the posting can
    // move. updated_at moved with any write, so a sighting could look new
    // for ever and hold every posting. A sighting the log does not date
    // (before it began) is not relied on: one posting is opened to see.
    const seenAt = await (async () => {
      if (!seen.length) return null;
      const ev = await db(`job_events?kind=eq.waiting&job_id=in.(${seen.map((r) => r.id).join(",")})&select=at&order=at.desc&limit=1`).catch(() => null);
      return sightingAt(seen, ev);
    })();
    const wentAt = went?.applied_at ? new Date(went.applied_at).getTime() : null;
    const rule = systemWall({ seenAt, wentAt });
    const UNOPENED = "or=(last_error.like.SmartRecruiters%20asks*,last_error.like.SmartRecruiters:%20held*)";
    if (rule === "set out") {
      const walled = await db("jobs?status=eq.queued&ats=eq.smartrecruiters", {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "needs_help", help_reason: "captcha", last_error: wallNote("SmartRecruiters", seen.length, seenAt), updated_at: new Date().toISOString() }),
      });
      if (walled?.length) console.log(`set out to be applied to by hand (a system-wide human check, met on ${seen.length} opened posting(s) this week): ${walled.length}`);
    } else if (rule === "probe") {
      let queued = (await db("jobs?status=eq.queued&ats=eq.smartrecruiters&select=id&order=score.desc.nullslast&limit=500").catch(() => null)) ?? [];
      // Nothing waiting, because every posting was set out unopened: one of
      // those (never opened, never sent) goes back as the probe, or the rule
      // could never see whether the check still stands.
      if (!queued.length) {
        const [one] = (await db(`jobs?status=eq.needs_help&ats=eq.smartrecruiters&${UNOPENED}&applied_at=is.null&confirm_state=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}&select=id&order=score.desc.nullslast,found_at.desc&limit=1`).catch(() => null)) ?? [];
        if (one) {
          const back = await db(`jobs?id=eq.${one.id}&status=eq.needs_help`, {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({ status: "queued", help_reason: null, last_error: null, attempts: 0, updated_at: new Date().toISOString() }),
          }).catch(() => null);
          if (back?.length) { queued = [{ id: one.id }]; console.log("a system-wide human check not met in the last week and nothing waiting: one posting set out unopened is offered as the probe"); }
        }
      }
      const rest = queued.slice(1).map((r) => r.id);
      for (let i = 0; i < rest.length; i += 50) {
        await db(`jobs?id=in.(${rest.slice(i, i + 50).join(",")})&status=eq.queued`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ status: "needs_help", help_reason: "captcha", last_error: "SmartRecruiters: held while one posting is opened to see whether its human check still stands. Nothing has been sent.", updated_at: new Date().toISOString() }),
        }).catch(() => {});
      }
      if (queued.length) { console.log(`a system-wide human check not met on any opened posting in the last week: one posting is opened this round to see, ${rest.length} held meanwhile`); used("system-wide human check probed again before being relied on"); }
    } else {
      const back = await db(`jobs?status=eq.needs_help&ats=eq.smartrecruiters&${UNOPENED}&applied_at=is.null&confirm_state=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "queued", help_reason: null, last_error: null, attempts: 0, updated_at: new Date().toISOString() }),
      }).catch(() => null);
      if (back?.length) { console.log(`a system-wide human check let an application through after it was last seen: ${back.length} posting(s) set out unopened are offered again`); used("postings set out unopened offered again once the check was gone", back.length); }
    }
  } catch { /* the queue is as it was */ }
  // A system whose Submit meets a human check for this browser, named in
  // HANDOFF_SYSTEMS (apply.yml; syshandoff.mjs): its queued postings go to
  // the person unopened, nothing typed or pressed. Named in neither that
  // nor HOLD_SYSTEMS any more, the postings handed over that way are
  // offered again (none was ever opened, so none can have been sent).
  if (!DRY_RUN) {
    const handing = handoffSystems(process.env.HANDOFF_SYSTEMS);
    for (const sys of handing) {
      try {
        const out = await db(`jobs?status=eq.queued&ats=eq.${encodeURIComponent(sys)}&applied_at=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}&select=id`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({ status: "needs_help", help_reason: "captcha", last_error: systemHandoffNote(sys), updated_at: new Date().toISOString() }),
        });
        if (out?.length) { console.log(`handed to the person unopened, its Submit meeting a human check for this browser (${sys}, HANDOFF_SYSTEMS): ${out.length}`); used("posting handed to the person unopened: its system's Submit meets a human check", out.length); }
      } catch { /* the queue is as it was */ }
    }
    for (const sys of HANDED_BEFORE.filter((s) => !handing.includes(s) && !HOLD_SYSTEMS.has(s))) {
      try {
        const prefix = systemHandoffNote(sys).split(".")[0];
        const back = await db(`jobs?status=eq.needs_help&help_reason=eq.captcha&ats=eq.${sys}&last_error=like.${encodeURIComponent(prefix)}*&applied_at=is.null&confirm_state=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}&select=id,last_error,submitted_at,applied_at`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({ status: "queued", help_reason: null, last_error: null, attempts: 0, updated_at: new Date().toISOString() }),
        });
        if (back?.length) { console.log(`handed over unopened while ${sys} was held, offered again now that it is not: ${back.length}`); used("posting handed over unopened offered again once its system was no longer held", back.length); }
      } catch { /* the queue is as it was */ }
    }
  }
  try {
    const gone = await db(`jobs?status=eq.queued&posted_at=lt.${encodeURIComponent(FRESH_SINCE)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "skipped", skip_reason: `posted more than ${FRESH_DAYS} days ago`, updated_at: new Date().toISOString() }),
    });
    if (gone?.length) console.log(`taken out of the queue as stale: ${gone.length}`);
  } catch { /* the queue is as it was */ }

  // Employers whose portal has asked for a human check on the last attempts.
  // Judged employer by employer, on what happened, and only briefly: each
  // application is its own attempt, and a portal that asks one visitor to
  // prove themselves often lets the next through.
  const CHECKED = new Map();
  {
    const since = new Date(Date.now() - 3 * 24 * 3600_000).toISOString().slice(0, 19) + "Z";
    const rows = (await db(`jobs?help_reason=eq.captcha&updated_at=gte.%22${since}%22&select=company&limit=1000`).catch(() => null)) ?? [];
    for (const r of rows) {
      const k = String(r.company ?? "").toLowerCase().trim();
      if (k) CHECKED.set(k, (CHECKED.get(k) ?? 0) + 1);
    }
    const walled = [...CHECKED.values()].filter((n) => n >= 3).length;
    if (walled) console.log(`employers whose portal asked for a human check three times in three days, resting until one of those days has passed: ${walled}`);
  }

  // Undated postings outside Workday, dated from their own pages
  // (postdate.mjs). The claim takes only postings shown to be fresh, and
  // these could never be shown, so they waited without a turn coming. A
  // plain request each, no browser; at most sixty a round. A page that says
  // no date leaves the posting as it was.
  if (LEADS_THE_ROUND && !DRY_RUN) {
    try {
      const rows = (await db(`jobs?status=eq.queued&posted_at=is.null&ats=neq.workday&select=id,url,apply_url&order=score.desc.nullslast&limit=60`).catch(() => null)) ?? [];
      const tally = { asked: 0, dated: 0, fresh: 0, old: 0, none: 0, failed: 0 };
      const how = {};
      for (const row of rows) {
        const at = row.apply_url || row.url;
        if (!/^https?:/i.test(String(at ?? ""))) continue;
        tally.asked++;
        let html = "";
        try {
          const res = await fetch(at, { headers: { "User-Agent": DATE_UA, Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(15_000) });
          if (!res.ok) { tally.failed++; continue; }
          html = (await res.text()).slice(0, 1_500_000);
        } catch { tally.failed++; continue; }
        const got = postedFrom(html);
        if (!got) { tally.none++; continue; }
        tally.dated++;
        how[got.how] = (how[got.how] ?? 0) + 1;
        const old = new Date(got.at).getTime() < Date.now() - FRESH_DAYS * 86_400_000;
        if (old) tally.old++; else tally.fresh++;
        await patchJob(row.id, old
          ? { posted_at: got.at, status: "skipped", skip_reason: `posted more than ${FRESH_DAYS} days ago, by its own page` }
          : { posted_at: got.at }).catch(() => {});
      }
      if (tally.asked) { console.log(`undated postings read for their date: ${JSON.stringify(tally)}; by where the date was ${JSON.stringify(how)}`); if (tally.fresh) used("undated posting dated from its own page, now in its turn", tally.fresh); }
    } catch { /* the queue is as it was */ }
  }
  // A human check that is established, not met once: the same employer's
  // portal has asked for one on two applications or more in two weeks. Its
  // other waiting postings were left in the queue to rest, counted as
  // "waiting its turn", and tried again when the rest ran out, to meet the
  // same check. They are real openings, and they are kept: set out for the
  // person, with the reason, and not opened by a browser again. The owner's
  // instruction of 28 Nov: keep finding them, stop the repeated attempts.
  if (LEADS_THE_ROUND && !DRY_RUN) {
    try {
      const since = new Date(Date.now() - 14 * 24 * 3600_000).toISOString().slice(0, 19) + "Z";
      const rows = (await db(`jobs?help_reason=eq.captcha&updated_at=gte.%22${since}%22&select=company&limit=2000`).catch(() => null)) ?? [];
      const times = new Map();
      for (const r of rows) {
        const name = String(r.company ?? "").trim();
        if (name) times.set(name, (times.get(name) ?? 0) + 1);
      }
      let setOut = 0;
      let employers = 0;
      for (const [name, n] of times) {
        if (n < 2) continue;
        // Never a posting offered once for a fix (jobs.reoffered_for): its
        // employer's checks may be the very stops the fix was for.
        const moved = (await db(`jobs?status=eq.queued&company=eq.${encodeURIComponent(name)}${REOFFER_COLUMN.on ? "&reoffered_for=is.null" : ""}`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            status: "needs_help",
            help_reason: "captcha",
            last_error: `This employer's portal asked for a human check on ${n} applications in the last two weeks, so this one was set out for you without being opened. Open the posting and apply by hand.`,
            updated_at: new Date().toISOString(),
          }),
        }).catch(() => null)) ?? [];
        if (moved.length) { setOut += moved.length; employers++; }
      }
      if (setOut) { console.log(`set out to be applied to by hand, without an attempt (a human check established at the employer): ${setOut} posting(s) at ${employers} employer(s)`); used("posting set out for an established human check, not attempted", setOut); }
    } catch { /* the queue is as it was */ }
  }

  // Two more walls that say the same thing every time, each learned from
  // what really happened and never from a guess. One live round spent six
  // of its nine attempts in one lane, about a minute each, finding them out
  // again.
  //
  // A board that takes applications only from a signed-in account: the
  // board is the employer's, so two such answers from one employer in three
  // days rest that employer the same way, for the same three days. Its
  // postings stay queued; nothing is thrown away.
  {
    const since = new Date(Date.now() - 3 * 24 * 3600_000).toISOString().slice(0, 19) + "Z";
    const rows = (await db(`jobs?help_reason=eq.login&last_error=ilike.*only%20from%20a%20signed-in%20account*&updated_at=gte.%22${since}%22&select=company&limit=1000`).catch(() => null)) ?? [];
    const seen = new Map();
    for (const r of rows) {
      const k = String(r.company ?? "").toLowerCase().trim();
      if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    let resting = 0;
    for (const [k, n] of seen) if (n >= 2) { CHECKED.set(k, Math.max(CHECKED.get(k) ?? 0, 3)); resting++; }
    if (resting) console.log(`employers whose board twice took applications only from a signed-in account, resting for three days: ${resting}`);
  }
  // ADP knows a person by one email across every employer. Once it has said,
  // three times, that an account exists under that email and applications
  // go through it only signed in, every ADP posting ends the same way — and
  // the sign-in itself is one this system does not get through. They go
  // straight to the by-hand list with that reason, without a browser being
  // opened on each. A person who signs in and applies clears them as usual.
  if (process.env.ADP_SIGNIN !== "1") {
    try {
      // By what ADP said, whatever has become of the posting since: one put
      // back in the queue keeps the words but not the reason beside them.
      const said = (await db("jobs?last_error=ilike.*ADP%20says%20an%20account%20already%20exists*&select=id,ats&limit=3").catch(() => null)) ?? [];
      const waiting = (await db("jobs?status=eq.queued&or=(ats.eq.adp,url.ilike.*adp.com*,apply_url.ilike.*adp.com*)&select=id&limit=200").catch(() => null)) ?? [];
      if (said.length || waiting.length) console.log(`note: ADP has said an account exists ${said.length >= 3 ? "three times or more" : `${said.length} time(s)`} on record (their portal is recorded as ${JSON.stringify([...new Set(said.map((r) => r.ats ?? "none"))])}); ${waiting.length} ADP posting(s) are queued`);
      // One is left to be opened while nothing on record says ADP's sign-in
      // was looked at by shape: what it really asks for is the evidence the
      // next change is built from (nothing is typed into it).
      const looked = said.length >= 3 && waiting.length ? ((await db("jobs?last_error=ilike.*ADP%27s%20sign-in%20was%20recorded%20by%20shape*&select=id&limit=1").catch(() => null)) ?? []) : [];
      const probe = said.length >= 3 && waiting.length && !looked.length ? waiting.shift() : null;
      if (probe) console.log("one ADP posting left queued, to record ADP's sign-in by shape (nothing typed into it)");
      if (said.length >= 3 && waiting.length) {
        const moved = (await db(`jobs?status=eq.queued&id=in.(${waiting.map((r) => r.id).join(",")})`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({
            status: "needs_help",
            help_reason: "login",
            last_error: "ADP says an account already exists under this email, and takes applications from it only signed in. Open the posting, sign in to ADP, and apply.",
            updated_at: new Date().toISOString(),
          }),
        }).catch(() => null)) ?? [];
        if (moved.length) console.log(`set out to be applied to by hand (ADP wants its own sign-in): ${moved.length}`);
      }
    } catch { /* the queue is as it was */ }
  }

  // Every job already applied to, as role + employer + place: see
  // samejob.mjs. A posting that is one of these under another address is
  // not applied to again; the same role in another town, or another role at
  // the same employer, is a different job and goes ahead.
  const APPLIED_JOBS = new Set();
  let STUBS_READ = true;
  {
    for (let from = 0; from < 20000; from += 1000) {
      const rows = (await db(`jobs?or=(status.in.(applied,interview,offer,rejected),help_reason.eq.unconfirmed)&select=title,company,location&order=id.asc&offset=${from}&limit=1000`).catch(() => null)) ?? [];
      for (const r of rows) { const k = jobKey(r); if (k) APPLIED_JOBS.add(k); }
      if (rows.length < 1000) break;
    }
    // Applications archived out of the database leave a stub (migration
    // 20261129100000): the same job still counts as applied to. Absent
    // before that migration; then there is nothing archived to read.
    for (let from = 0; from < 20000; from += 1000) {
      const rows = (await db(`archive_stubs?select=title,company,location&order=job_id.asc&offset=${from}&limit=1000`).catch(() => { STUBS_READ = false; return null; })) ?? [];
      for (const r of rows) { const k = jobKey(r); if (k) APPLIED_JOBS.add(k); }
      if (rows.length < 1000) break;
    }
    console.log(`jobs already applied to, by role, employer and place: ${APPLIED_JOBS.size}`);
  }
  // Taken up by a worker in this run and not yet finished.
  const IN_HAND_JOBS = new Set();
  // Postings a rehearsal has already looked at in this run. A dry run puts
  // each back in the queue as it found it, and the same run then claimed it
  // again and again until its count ran out: two postings were opened
  // thirteen times between them (30 Nov 2026, run 46337622857). Once each.
  const REHEARSED = new Set();
  // Postings left queued by the own-site hold, counted once each.
  const HELD_OWN = new Set();
  let sameJobSkipped = 0;

  // Applications already sent to each employer today. Ten, where it was
  // five: the owner wants several jobs at one employer applied to, and the
  // rule above is what keeps those from being the same job twice.
  const PER_EMPLOYER_DAILY = Math.max(1, Number(process.env.PER_EMPLOYER_DAILY || 10));
  const SENT_TO = new Map();
  {
    // Whole seconds. Inside an or=(…) the fraction's full stop reads as the
    // separator between a column, an operator and a value, the request was
    // refused, and — the refusal being swallowed — every employer started
    // each run at zero: Live Nation was sent four in a day under a limit of
    // three.
    const since = new Date(Date.now() - 24 * 3600_000).toISOString().slice(0, 19) + "Z";
    // By when it was sent, whatever it is filed as now: an application later
    // re-filed as unconfirmed still reached that employer today.
    let sent = await db(
      `jobs?or=(applied_at.gte.%22${since}%22,and(help_reason.eq.unconfirmed,updated_at.gte.%22${since}%22))&select=company&limit=2000`,
    ).catch((e) => {
      console.log(`could not read what was sent in the last day: ${String(e?.message ?? e).slice(0, 120)}`);
      return null;
    });
    // The plain question, if the fuller one is refused: a limit that counts
    // too little is still a limit, and one that counts nothing is not.
    sent ??= await db(`jobs?applied_at=gte.${encodeURIComponent(since)}&select=company&limit=2000`).catch(() => null);
    sent ??= [];
    for (const r of sent) {
      const k = String(r.company ?? "").toLowerCase().trim();
      SENT_TO.set(k, (SENT_TO.get(k) ?? 0) + 1);
    }
  }
  // A run may be given its own radius for a test; otherwise the panel's.
  {
    const busy = [...SENT_TO.entries()].filter(([, n]) => n >= PER_EMPLOYER_DAILY).map(([k, n]) => `${k}:${n}`);
    // How many, never which: the log is read by people who are not the owner.
    console.log(`employers at the ${PER_EMPLOYER_DAILY}-a-day limit: ${busy.length}`);
  }
  // The owner's radius with three miles of give: a posting a mile past the
  // line is not a different commute.
  const RADIUS_SET = Number(process.env.RADIUS_MILES || 0) || Number(cfgRow?.radius_miles ?? 0);
  const RADIUS = RADIUS_SET > 0 ? RADIUS_SET + 3 : 0;

  // What sits in the queue measured and beyond the radius is never picked
  // up either — eighty-seven of one system's hundred and seven "ready" were
  // these. Taken out, with the distance as the reason; only where the radius
  // is the panel's own and not one given to this run alone.
  if (RADIUS > 0 && !process.env.RADIUS_MILES) {
    try {
      const far = await db(`jobs?status=eq.queued&distance_miles=gt.${RADIUS}&or=(remote.is.null,remote.is.false)`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "skipped", skip_reason: `beyond the ${RADIUS_SET} mi radius`, updated_at: new Date().toISOString() }),
      });
      if (far?.length) console.log(`taken out of the queue as beyond the radius: ${far.length}`);
    } catch { /* the queue is as it was */ }
  }
  const withinReach = (j) =>
    !(RADIUS > 0) || j?.remote === true || (j?.distance_miles != null && Number(j.distance_miles) <= RADIUS);
  const dailyCap = Number(cfgRow?.daily_cap ?? 50);
  let sentToday = Number(await rpc("applications_today")) || 0;
  const remainingToday = Math.max(0, dailyCap - sentToday);

  if (!DRY_RUN && remainingToday === 0) {
    console.log(`Daily cap reached: ${sentToday} of ${dailyCap} already sent today.`);
    process.exit(0);
  }
  if (!DRY_RUN) {
    console.log(`${sentToday} of ${dailyCap} sent today; up to ${remainingToday} more.`);
  }

  // The profile's defaults the person never confirmed, held for them
  // (factgate.mjs): the applier answers as though they were not on file, so
  // only a form that asks one waits, parked on the fact itself, and the
  // person's confirmation in the review sends it back. The statements they
  // answered there settle every wording of theirs. The review's record
  // (review_marks, migration 20261129110000) is read with the person's own
  // session; a database without it holds nothing (nothing could be
  // confirmed there), and says so.
  {
    // Held only once the database can send a held posting back when the
    // person confirms (migration 20261129170000: the review_marks trigger and
    // the verified profile). Before it, a hold would park postings nothing
    // could release, so nothing is held and the round goes on as before.
    const gateReady = await db("rpc/question_statement", { method: "POST", body: JSON.stringify({ k: "are you at least 18 years of age" }) }).then(() => true, () => false);
    const marks = gateReady ? await allRows(db, "review_marks?select=item,state,value&order=item.asc", 5000).then((r) => r ?? [], () => null) : null;
    HOLD.marksRead = marks !== null;
    if (!gateReady) console.log("default facts: the database cannot yet release a held posting on confirmation (migration 20261129170000), so nothing is held");
    HOLD.held = marks === null ? [] : heldFacts(profileRow, marks);
    // The person's standing choices for voluntary self-identification
    // (selfid.mjs): from the review's record and from a column of the
    // profile they set themselves; a column still at its default is no
    // choice. With CANDIDATE_INTEL on, a veteran status nobody chose is
    // theirs to choose there, not a held fact declined for them.
    SELF.prefs = selfIdPrefs(profileRow, marks ?? []);
    if (INTEL) HOLD.held = HOLD.held.filter((f) => f !== "veteran_status");
    {
      const c = Object.entries(SELF.prefs).filter(([k]) => k !== "hispanic").reduce((t, [, v]) => { t[v?.choice ?? "none"] = (t[v?.choice ?? "none"] ?? 0) + 1; return t; }, {});
      console.log(`self-identification, the person's standing choices: ${c.own ?? 0} their own words, ${c.decline ?? 0} decline, ${c.ask ?? 0} ask each time, ${c.none ?? 0} not chosen; ${INTEL ? "nothing is chosen for them where none is made" : "the form's own way of declining still stands in for a choice not made (CANDIDATE_INTEL is not 1)"}`);
    }
    // And the answer path's own statements, with when each was said (answerpath.mjs).
    HOLD.more = statementsWithTimes(marks ?? []);
    HOLD.statements = { ...HOLD.more.said, ...statementsFrom(marks ?? []) };
    HOLD.marks = marks ?? [];
    if (!HOLD.marksRead && gateReady) console.log("default facts: the review's record is not in this database yet, so nothing is held for confirmation");
    else console.log(`default facts held for the person's confirmation: ${HOLD.held.length}${HOLD.held.length ? ` (${HOLD.held.join(", ")})` : ""}; statements answered: ${Object.keys(statementsFrom(HOLD.marks)).length} of 4${Object.keys(HOLD.statements).length > Object.keys(statementsFrom(HOLD.marks)).length ? ` (and ${Object.keys(HOLD.statements).length - Object.keys(statementsFrom(HOLD.marks)).length} of the answer path's)` : ""}`);
    if (HOLD.held.length) used("default fact held for the person's confirmation", HOLD.held.length);
  }
  // With CANDIDATE_INTEL on, each self-identification column holds what the
  // person chose (their own words, or their standing decline) and nothing
  // where they chose nothing or asked to be asked (selfid.mjs maskSelfId).
  const asMine = (row) => (INTEL ? maskSelfId(row, SELF.prefs) : row);
  const p = { ...asVerified(profileRow, HOLD.held), statements: HOLD.statements };
  if (INTEL) Object.assign(p, asMine(p));
  p.selfid = SELF.prefs;
  const names = (p.full_name || "").trim().split(/\s+/);
  p.first_name = names[0] || "";
  p.last_name = names.length > 1 ? names[names.length - 1] : "";
  HOLD.full = { ...asMine(profileRow), first_name: p.first_name, last_name: p.last_name, statements: HOLD.statements };
  HOLD.masked = p;

  // Once a round, in the lane that always runs.
  // The person's own key to the writing model, where they have saved one.
  if (await useOwnKey(db)) console.log("writing on this person's own key.");
  // provision.mjs / deident.mjs: the person's fair share of the shared free
  // models for the day, and their identifiers kept back from every provider.
  {
    const share = await provisionRound(db).catch(() => null);
    const kept = usePersonalFacts(HOLD.full);
    if (share) console.log(`model allowance: ${share.perDay === Infinity ? "no shared limit set" : `a share of ${share.perDay} request(s) today`} across ${share.people} person(s), ${share.usedToday} used; ${kept} identifier kind(s) kept back from the providers.`);
  }
  if (LEADS_THE_ROUND || process.env.ANSWERS_ONLY === "true") await refreshAnswers(p).catch(() => {});
  // Started because the profile was saved: the questions are gone through
  // with it and nothing else is done.
  if (process.env.ANSWERS_ONLY === "true") {
    console.log("Answers gone through after a change to the profile; no applications on this run.");
    process.exit(0);
  }
  // The owner's standing order: postings scored into the middle band are
  // sent, not held for a yes. Done once a round, by the first lane, on a
  // round that sends for real.
  // It is the owner's order about the owner's own search. Anyone else's
  // middle band stays held for their yes: their bar is theirs.
  if (process.env.SEND_REVIEW !== "false" && !DRY_RUN && LEADS_THE_ROUND && !process.env.AP_ACT_AS) {
    const moved =
      (await db("jobs?status=eq.review", {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "queued", updated_at: new Date().toISOString() }),
      }).catch(() => null)) ?? [];
    if (moved.length) console.log(`review: ${moved.length} posting(s) that were held for a yes are now in the queue.`);
  }
  // Sign-ups a portal refused for a password shorter than it wanted, from
  // before one of sixteen characters or more was always used (28 Nov 2026,
  // 02:00 UTC). The condition that stopped them has changed, so they are
  // offered once more; one refused after that date is not touched by this.
  if (!DRY_RUN && LEADS_THE_ROUND) {
    const again =
      (await db(`jobs?status=eq.needs_help&help_reason=eq.login&last_error=ilike.*password%20rejected%20by%20portal*&updated_at=lt.2026-11-28T02:00:00Z&applied_at=is.null&confirm_state=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "queued", help_reason: null, attempts: 0, updated_at: new Date().toISOString() }),
      }).catch(() => null)) ?? [];
    if (again.length) { console.log(`set to be tried again now that passwords are long enough: ${again.length} posting(s).`); used("stops put back in the queue", again.length); }
  }
  // A rehearsal sends nothing, so what an old one left marked as stopped
  // was never tried for real. The audit found ten such on one account,
  // sitting in the by-hand list for no reason. They go back in the queue.
  if (!DRY_RUN && LEADS_THE_ROUND) {
    const back =
      (await db(`jobs?status=eq.needs_help&help_reason=eq.dry_run&applied_at=is.null&confirm_state=is.null${SUBMIT.column ? "&submitted_at=is.null" : ""}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "queued", help_reason: null, attempts: 0, updated_at: new Date().toISOString() }),
      }).catch(() => null)) ?? [];
    if (back.length) { console.log(`rehearsed, never sent: ${back.length} posting(s) put back in the queue.`); used("stops put back in the queue", back.length); }
  }
  // All of them: the database gives a thousand at a time (pages.mjs).
  // An answer the rules once assumed (generated) for a question only the
  // person can answer is never used, even where the answers pass above could
  // not put it back.
  // An answer the person said (answers.provenance) is theirs, whatever an
  // older page left it marked as.
  const everyAnswer = ((await allRows(db, `answers?confirmed=eq.true&select=q_key,question,answer,generated${(await provenanceKnown()) ? ",provenance" : ""}&order=q_key.asc`, 8000).catch(() => db("answers?confirmed=eq.true&select=q_key,answer"))) ?? [])
    .filter((a) => !(machineAssumed(a) && personOnly(a.question || a.q_key)))
    .filter((a) => { const drop = notTheirsNow(a); if (drop) used("saved answer not used: not said by the person, to a question only they answer"); return !drop; });
  CONFIRMED_QUALS = confirmedQualifications(everyAnswer);
  // What the record knows (knowledge.mjs) answers from the person's own
  // answers, their experience bank and search settings; once a round, the
  // person's own summary of it is kept for their review.
  KNOW.answers = everyAnswer;
  KNOW.search = cfgRow ?? null;
  await allRoles();
  if (LEADS_THE_ROUND) await keepKnowledge(p).catch(() => {});
  // Parked postings whose every question the record now answers (answerpath.mjs), back in the queue, guarded as every other offer.
  if (!DRY_RUN && LEADS_THE_ROUND) await answerableBack({ db, profile: p, roles: ROLE_ROWS, answers: everyAnswer, search: cfgRow ?? null, marks: HOLD.marks, submitColumn: SUBMIT.column, reofferColumn: REOFFER_COLUMN.on, model: Boolean(process.env.GEMINI_API_KEY), sentPerhaps, mayOfferAgain, used }).catch(() => {});
  // Those are about the person, not answers to a form's question: kept out
  // of what is matched against forms, so a line of theirs is never typed
  // into a box that wanted Yes or No.
  // And the answers the model wrote that were kept for reuse
  // (saveGeneratedAnswer). They were saved for the next form but never read
  // back, because only confirmed answers were loaded: measured 28 Nov, 19.4
  // questions put to the model for every Workday application sent. Now used
  // where safe (normalize.mjs withRemembered): newer than the person's record
  // and 60 days, and never over an answer the person confirmed.
  const remembered = await allRows(db, "answers?confirmed=eq.false&generated=eq.true&reusable=eq.true&select=q_key,answer,created_at,generated&order=q_key.asc", 8000).catch(() => []) ?? [];
  // When the person's own facts last changed (migration 20261128110000);
  // updated_at, which bookkeeping writes also move, where it is not there.
  const usable = withRemembered(everyAnswer, remembered, profileRow?.facts_at ?? profileRow?.updated_at);
  // Model picks kept for an exact list (answer_picks), from after the
  // person's record last changed and within 60 days.
  {
    const since = Math.max(Date.parse(profileRow?.facts_at ?? profileRow?.updated_at ?? "") || 0, Date.now() - 60 * 86_400_000);
    const n = await loadPicks(since).catch(() => 0);
    if (n) used("list picks kept for an exact list, loaded", n);
  }
  if (usable.length > everyAnswer.length) used("answers the model wrote before, kept for reuse", usable.length - everyAnswer.length);
  // And, with CANDIDATE_INTEL on, not an answer about one posting's
  // qualifications or pay (never the next posting's), nor a
  // self-identification the person did not give or has since made a
  // standing choice about (intel.mjs notUsedNow): the record answers those.
  const answers = usable.filter((a) => !/^about you /i.test(String(a.q_key ?? "")) && !notTheirsNow(a))
    .filter((a) => { const drop = INTEL && notUsedNow(a, SELF.prefs); if (drop) used("saved answer not used: a former default the record now answers"); return !drop; });
  if (CONFIRMED_QUALS.length) used("qualification the person confirmed beyond the resume", CONFIRMED_QUALS.length);

  // Adopt the row the panel opened when it dispatched this run.
  //
  // The panel inserts a "running" row the moment the button is pressed, and
  // this used to insert a SECOND one and close that instead — so every press
  // left a row reading "running" on the dashboard forever, next to a "done"
  // row it had not made. That is precisely what "I pressed apply and nothing
  // happened" looks like, while the run was in fact working.
  const open = (await db(
    "runs?kind=eq.apply&status=eq.running&order=started_at.desc&limit=1&select=id,started_at",
  ).catch(() => null)) ?? [];
  const waiting = open[0];
  const freshEnough =
    waiting && Date.now() - new Date(waiting.started_at ?? 0).getTime() < 20 * 60_000;

  const run = freshEnough
    ? waiting
    : (
        await db("runs", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify([{ kind: "apply" }]),
        })
      )[0];
  if (freshEnough) console.log("picked up the run the panel started");

  // Say how far along it is, every job.
  //
  // Twenty-five jobs is forty minutes of work, and the dashboard showed one
  // unchanging line for all of it. A run that cannot say "4 of 25" is
  // indistinguishable from a run that has died.
  const progress = async (done, total, tally) =>
    await db(`runs?id=eq.${run.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        processed: tally.applied,
        message:
          `${done} of ${total} — applied ${tally.applied}, ` +
          `need you ${tally.needs_help ?? 0}, skipped ${tally.skipped ?? 0}`,
      }),
    }).catch(() => {});

  await heartbeat({ online: true, state: "applying" });

  // No switch that hides the browser's automation from a site: a site that
  // asks whether a program is visiting is told the truth (docs/BOARDS.md).
  const browser = await chromium.launch({ args: ["--no-sandbox"] });

  const tally = { applied: 0, needs_help: 0, skipped: 0, errors: 0 };
  // One line per job, printed together at the very end. Four workers
  // interleave several hundred lines, and reading how a run went meant
  // scrolling back through all of them for the four that matter.
  const recap = [];
  // Declared out here because the finally block reports it.
  let ranOut = false;

  try {
    await requeueStaleParked();
    await requeueAwaitingMail();
    await requeueForTrial();

    // What is actually in the queue, by portal and by status.
    //
    // A Greenhouse-only run found none to claim after forty tries, although
    // discovery had just inserted 159 of them. Counting beats guessing at
    // where they went.
    const census = async (status) => {
      const rows =
        (await db(`jobs?status=eq.${status}&select=ats&limit=2000`).catch(() => null)) ?? [];
      const by = {};
      for (const r of rows) by[r.ats ?? "none"] = (by[r.ats ?? "none"] ?? 0) + 1;
      return { total: rows.length, by };
    };
    // How much of the queue is actually within reach.
    if (RADIUS > 0) {
      const rows =
        (await db("jobs?status=eq.queued&select=ats,remote,distance_miles,posted_at&limit=3000").catch(() => null)) ?? [];
      const reach = {};
      const age = { fresh: 0, older: 0, undated: 0 };
      for (const r of rows) {
        const near = r.remote === true || (r.distance_miles != null && r.distance_miles <= RADIUS);
        if (near) {
          if (!r.posted_at) age.undated++;
          else if (r.posted_at >= FRESH_SINCE) age.fresh++;
          else age.older++;
        }
        const a = (reach[r.ats ?? "none"] ??= { within: 0, unmeasured: 0, beyond: 0 });
        if (r.remote === true || (r.distance_miles != null && r.distance_miles <= RADIUS)) a.within++;
        else if (r.distance_miles == null) a.unmeasured++;
        else a.beyond++;
      }
      console.log(`queue within ${RADIUS} mi: ${JSON.stringify(reach)}`);
      console.log(`of those in reach, posted within ${FRESH_DAYS} days: ${JSON.stringify(age)}`);
    }
    for (const st of ["queued", "new", "review", "needs_help", "skipped"]) {
      const c = await census(st);
      if (c.total) console.log(`queue ${st}: ${c.total} ${JSON.stringify(c.by)}`);
    }

    // Why the skipped ones were skipped.
    //
    // 575 Greenhouse postings sit in "skipped" against 313 Workday in the
    // whole queue. If the reason is distance that is the filter working; if
    // it is anything else it is hundreds of applications being thrown away
    // every run, and the two need opposite responses.
    const skipped =
      (await db("jobs?status=eq.skipped&select=ats,skip_reason&limit=2000").catch(() => null)) ??
      [];
    const reasons = {};
    for (const r of skipped) {
      const why = String(r.skip_reason ?? "none").replace(/:.*$/, "").trim().slice(0, 40);
      const k = `${r.ats ?? "none"} / ${why}`;
      reasons[k] = (reasons[k] ?? 0) + 1;
    }
    const topSkips = Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (topSkips.length) console.log(`skipped because: ${JSON.stringify(Object.fromEntries(topSkips))}`);

    // Why discovery drops what it drops.
    //
    // 2687 of 3029 postings are filtered out every run and the reason for
    // each was recorded and then never shown anywhere — so whether the
    // radius is too tight, remote is excluded, or the titles are too narrow
    // has been unanswerable. It is in the last discover run's detail.
    const lastFind =
      (await db("runs?kind=eq.discover&order=started_at.desc&limit=1&select=detail").catch(
        () => null,
      )) ?? [];
    const why = lastFind[0]?.detail?.filtered_by;
    if (why) {
      const top = Object.entries(why)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);
      console.log(`discovery filtered: ${JSON.stringify(Object.fromEntries(top))}`);
    }

    const limit = DRY_RUN ? MAX_JOBS : Math.min(MAX_JOBS, remainingToday);

    // Several at once.
    //
    // A measured run spent 125 seconds per job and did them strictly one
    // after another, which is the real ceiling on volume: the time goes on
    // page loads and portals thinking, not on anything this process is
    // doing, so most of it is spent waiting. claim_next_job already hands
    // each worker a different job — it locks the row and skips locked ones —
    // so there is nothing to coordinate.
    //
    // Each worker gets its own browser context: separate cookies, so two
    // workers signing in to the same portal do not fight over one session.
    let taken = 0;
    let done = 0;
    let switchedOff = false;

    // Stop before the runner does.
    //
    // GitHub killed a 25-job run at its 50-minute cap with twelve done, and
    // a killed run runs no cleanup: the dashboard read "running" forever and
    // the jobs it had claimed stayed claimed. Leaving on our own terms means
    // the run closes, the tally is honest, and whatever was not reached goes
    // back to the queue rather than counting as an attempt.
    const budgetMs = Math.max(1, Number(process.env.RUN_BUDGET_MIN ?? 300)) * 60_000;
    const deadline = Date.now() + budgetMs;

    const BUSY_COMPANIES = new Set();
    const CLAIMING = new Set();
    const STALLED_COMPANIES = new Set();
    const INCOMPLETE_AT = new Map();
    // What a portal's session is made of once it has been verified, by
    // employer: handed to the next application there so that it is not
    // asked for a second emailed code.
    const SESSIONS = new Map();
    const companyOf = (j) => String(j?.company ?? j?.id ?? "").toLowerCase().trim();

    async function worker(slot) {
      COST.contexts++;
      const ctx = await browser.newContext(CONTEXT_OPTIONS);
      let claimedCo = null;
      try {
        while (true) {
          // A claim that was won and then given up before it was run.
          if (claimedCo) { CLAIMING.delete(claimedCo); claimedCo = null; }
          if (taken >= limit) break;
          // Held at a Submit button by STOP or by the day's cap: nothing more
          // is taken in this round.
          if (SUBMIT.stopHit || SUBMIT.capHit || STOPPING.at) break;
          // A job takes minutes; starting one with less than that left only
          // guarantees it is interrupted.
          if (Date.now() > deadline - 4 * 60_000) {
            if (!ranOut) {
              ranOut = true;
              console.log("time budget reached — finishing the jobs in flight and stopping.");
            }
            break;
          }
          // Ask the database how many have gone out, not this process.
          //
          // The count used to be read once at the start and added to locally,
          // which is right for one run and wrong for two: a Greenhouse lane
          // and a Workday lane side by side would each believe the whole
          // remainder was theirs and together send twice the cap. Read before
          // every claim, the worst overshoot is the handful of jobs already
          // in flight when the line is crossed.
          if (!DRY_RUN) {
            const fresh = Number(await rpc("applications_today").catch(() => null));
            if (Number.isFinite(fresh)) sentToday = Math.max(sentToday, fresh);
          }
          if (!DRY_RUN && sentToday >= dailyCap) {
            console.log(`Daily cap reached: ${sentToday} of ${dailyCap}.`);
            break;
          }
          // Near the cap, what other workers and lanes have in hand counts
          // too: each may yet be sent, and at one short of the cap every
          // worker claiming at once would each send. Asked only near it.
          if (!DRY_RUN && dailyCap - sentToday <= 64) {
            const held = await db("jobs?status=eq.applying&select=id&limit=200").catch(() => null);
            if (Array.isArray(held) && sentToday + held.length >= dailyCap) {
              console.log(`Daily cap reached with what is in hand: ${sentToday} sent and ${held.length} in hand, of ${dailyCap}.`);
              break;
            }
          }
          // The switch, read again before every claim. It was read once, at
          // the start: switched off on the dashboard partway through a
          // person's round, it stopped nothing until the next round, and the
          // end-to-end certification (loadtest/e2e/scenarios.mjs start-stop)
          // saw four more applications go out after it. What is in hand
          // finishes; nothing more is taken. A read that fails changes nothing.
          if (AUTOPILOT_WATCHED) {
            const [now] = (await db("profile?id=eq.1&select=autopilot").catch(() => null)) ?? [];
            if (now && now.autopilot !== true) {
              SUBMIT.stopSeenAt ??= Date.now();
              if (!switchedOff) {
                switchedOff = true;
                console.log("Autopilot was switched off during this round: finishing what is in hand, taking nothing more.");
              }
              break;
            }
          }
          // Asked again after the waits above, and taken in the same breath:
          // the workers all passed the first look while each waited on the
          // database, so four went out on a cap of two (scenarios.mjs
          // fair-share).
          if (taken >= limit) break;
          const mine = ++taken;

          let job = null;
          // ATS_ONLY exists to put a run against one kind of portal.
          //
          // The queue holds hundreds of Greenhouse and Lever postings that no
          // run has ever reached, because Workday outnumbers them four to one
          // and every claim came back Workday. Testing the plain-HTML portals
          // needed a way to ask for them rather than waiting for chance.
          const want = String(process.env.ATS_ONLY ?? "").toLowerCase().trim();

          // With a portal asked for, claim that portal's job directly.
          //
          // claim_next_job hands out the highest-scoring queued job, and 430
          // Workday postings rank above the 204 Greenhouse ones — so sixty
          // claims never reached a single Greenhouse job and the run
          // reported there were none. Claiming by id, conditional on the row
          // still being queued, lets a run test one portal without waiting
          // for every job above it to be applied to first.
          // The fast lane first (fastlane.mjs): postings put up in the last
          // 48 hours and scored at or above the person's bar, best first;
          // one claim in four the backlog first; then the lane's query as it
          // always was, which finds whatever the tiers before it did not.
          for (const tier of want ? laneTiers({ sentToday, bar: FAST_BAR, freshOnly: FRESH_ONLY }) : []) {
            if (job) break;
            const win = laneWindow(tier, { workday: want === "workday", freshSince: FRESH_SINCE, fastFrom: fastSince(), bar: FAST_BAR });
            const rows =
              (await db(
                // "none": the jobs with no portal named — an employer's own
                // website — which the general form-filler takes.
                // "other": every system without a lane of its own — iCIMS,
                // Workable, SmartRecruiters, BambooHR, JazzHR, Recruitee and
                // whatever is read next — whose forms the general
                // form-filler takes as it finds them.
                `jobs?status=eq.queued&${
                  want === "none"
                    ? "ats=is.null"
                    : want === "other"
                      ? "ats=not.in.(workday,greenhouse,oracle,successfactors,ashby,lever,linkedin,indeed,ziprecruiter)&ats=not.is.null"
                      : `ats=eq.${encodeURIComponent(want)}`
                }` +
                  (RADIUS > 0 ? `&and=(or(remote.is.true,distance_miles.lte.${RADIUS}))` : "") +
                  // Fresh postings only, and not a setting: posted inside the
                  // last fourteen days. A posting with no date cannot be shown
                  // to be fresh and is left out with the rest (laneWindow).
                  win.filter +
                  // The newest first, and the better match among those of
                  // a day: an application in the first days of a posting is
                  // read; one in its second week often is not. In the fast
                  // lane, the best match first.
                  // Never a posting whose Submit was ever pressed.
                  (SUBMIT.column ? "&submitted_at=is.null" : "") +
                  `&attempts=lt.3&order=${win.order}&limit=${SHARD ? 40 * SHARD.n : 30}&select=*`,
              ).catch(() => null)) ?? [];
            for (const row of rows) {
              // One application per employer at a time.
              //
              // Two Block jobs ran side by side and each was emailed a code
              // under the identical subject, "Security code for your
              // application to Block". Nothing in either message says which
              // application it is for. Both went through, which was order of
              // arrival and not design. Taking a different employer's job
              // while one is in flight costs nothing and removes the question.
              // Another runner's employer.
              if (SHARD && shardFor(companyOf(row), SHARD.n) !== SHARD.i) continue;
              // This employer's portal has asked for a person three times in
              // three days, and has sent nothing through in that time. Its
              // postings stay queued and are tried again as those days pass;
              // every other employer goes on as before.
              if ((CHECKED.get(companyOf(row)) ?? 0) >= 3 && !(SENT_TO.get(companyOf(row)) > 0)) continue;
              if (REHEARSED.has(row.id)) continue;
              // Held until outbound protection covers the engine's own pages
              // (OWN_SITE_HOLD, set by apply.yml): a posting on an employer's
              // own site or a system nobody here knows is left queued, never
              // opened by the engine's unguarded browser.
              if (OWN_SITE_HOLD && trialScope(row) === "own") { HELD_OWN.add(row.id); continue; }
              if (heldSystem(row)) { HELD_OWN.add(row.id); continue; }
              if (BUSY_COMPANIES.has(companyOf(row)) || CLAIMING.has(companyOf(row))) continue;
              // An employer whose form stopped one application in this run
              // will stop the next for the same reason — and a portal that
              // emails a code for every attempt sends the owner one each
              // time. Three codes for three stalled attempts is noise in
              // somebody's inbox. One attempt; the rest wait for a run that
              // follows a fix.
              if (STALLED_COMPANIES.has(companyOf(row))) continue;
              // And only so many to one employer in a day. Eight went to
              // Carvana this afternoon; a recruiter who sees one name on
              // eight requisitions reads it as noise, not interest.
              if ((SENT_TO.get(companyOf(row)) ?? 0) >= PER_EMPLOYER_DAILY) continue;
              // An employer the owner has blocked, for everybody: set aside
              // where it is found, and never claimed.
              if (isBlocked(row)) {
                await patchJob(row.id, { status: "skipped", skip_reason: BLOCKED_REASON, updated_at: new Date().toISOString() }).catch(() => {});
                continue;
              }
              // The same job under another address: set aside, and said so
              // on its own record.
              {
                const k = jobKey(row);
                if (k && IN_HAND_JOBS.has(k)) continue;
                if (k && APPLIED_JOBS.has(k)) {
                  sameJobSkipped++;
                  await patchJob(row.id, { status: "skipped", skip_reason: "the same role at this employer in this place was already applied to", updated_at: new Date().toISOString() }).catch(() => {});
                  continue;
                }
              }
              // The status filter is the lock: whichever worker patches the
              // row first gets it, and the others see nothing come back.
              // Marked before the claim is asked for, not after it comes
              // back: two workers that looked in the same instant each saw
              // the employer free, and two codes were emailed for it.
              // One more look at the record itself, at the last moment. The
              // list above was read when this run began, and another run —
              // a different lane, started a minute later — keeps its own.
              // An audit found one job sent twice inside two days.
              {
                const k = jobKey(row);
                const others = k && row.company
                  ? ((await db(`jobs?company=eq.${encodeURIComponent(row.company)}&status=in.(applied,applying,interview,offer,rejected)&id=neq.${row.id}&select=status,title,company,location&limit=200`).catch(() => null)) ?? [])
                  : [];
                // And the employer's archived applications (their stubs).
                const archived = k && row.company && STUBS_READ
                  ? ((await db(`archive_stubs?company=eq.${encodeURIComponent(String(row.company).slice(0, 200))}&select=status,title,company,location&limit=1000`).catch(() => null)) ?? [])
                  : [];
                const same = [...others, ...archived].filter((o) => jobKey(o) === k);
                if (same.some((o) => o.status !== "applying")) {
                  APPLIED_JOBS.add(k);
                  sameJobSkipped++;
                  await patchJob(row.id, { status: "skipped", skip_reason: "the same role at this employer in this place was already applied to", updated_at: new Date().toISOString() }).catch(() => {});
                  continue;
                }
                if (same.length) continue; // in another run's hands right now
              }
              CLAIMING.add(companyOf(row));
              const won =
                (await db(`jobs?id=eq.${row.id}&status=eq.queued${SUBMIT.column ? "&submitted_at=is.null" : ""}`, {
                  method: "PATCH",
                  headers: { Prefer: "return=representation" },
                  body: JSON.stringify({
                    status: "applying",
                    attempts: (row.attempts ?? 0) + 1,
                    updated_at: new Date().toISOString(),
                  }),
                }).catch(() => null)) ?? [];
              if (won.length) { job = { ...row, attempts: (row.attempts ?? 0) + 1 }; claimedCo = companyOf(row); { const k = jobKey(row); if (k) IN_HAND_JOBS.add(k); } if (DRY_RUN) REHEARSED.add(row.id); break; }
              CLAIMING.delete(companyOf(row));
            }
          }
          if (want && !job) console.log(`No queued ${want} jobs left${FRESH_ONLY ? " in the fast lane" : ""}.`);

          // Hold the ones we pass over until a match is found, then give
          // them all back at once.
          //
          // Releasing each immediately put it straight back at the front of
          // the queue — it is still the highest-scoring job there — so the
          // next claim returned the same one again. A hundred and sixty
          // claims cycled over the same few Workday postings and reported
          // that no Greenhouse jobs existed, while 204 of them sat queued.
          const parked = [];
          // A fresh-only round works by portal lane; the queue's own claim
          // could hand out a backlog posting, so it is not asked.
          if (FRESH_ONLY && !want) { console.log("a fresh-only round claims by portal lane; nothing claimed here."); break; }
          for (let look = 0; !job && look < (want ? 0 : 1); look++) {
            const claimed = await rpc("claim_next_job");
            const got = Array.isArray(claimed) ? claimed[0] : claimed;
            if (!got) break;
            // A rehearsal's own posting handed out again: put back, and
            // nothing more is asked of the queue by this worker.
            if (REHEARSED.has(got.id)) { parked.push(got); break; }
            if (OWN_SITE_HOLD && trialScope(got) === "own") { HELD_OWN.add(got.id); parked.push(got); break; }
            if (heldSystem(got)) { HELD_OWN.add(got.id); parked.push(got); break; }
            if (!want || String(got.ats ?? "").toLowerCase() === want) { job = got; if (DRY_RUN) REHEARSED.add(got.id); break; }
            parked.push(got);
          }
          for (const p2 of parked) {
            // Unspent: a perfectly good posting, simply not the one this run
            // is testing.
            await patchJob(p2.id, {
              status: "queued",
              attempts: Math.max(0, (p2.attempts ?? 1) - 1),
            }).catch(() => {});
          }
          if (want && parked.length) {
            console.log(`    passed over ${parked.length} job(s) that were not ${want}`);
          }
          if (!job) { if (!want) console.log("Queue empty."); break; }

          // The other way in — the queue's own claim — does not carry the
          // distance, so look it up before going any further.
          if (RADIUS > 0 && job.distance_miles === undefined) {
            const [where] = (await db(`jobs?id=eq.${job.id}&select=remote,distance_miles`).catch(() => null)) ?? [];
            if (where) Object.assign(job, where);
          }
          // The posting's text from the shared catalogue when its own copy
          // is not kept (migration 20261128140000, stage 2): tailoring and
          // the model's answers read it.
          if (!job.description) {
            const [text] = (await db(`jobs?id=eq.${job.id}&select=description:full_description`).catch(() => null)) ?? [];
            if (text?.description) job.description = text.description;
          }
          // Its employment type, if known, against the person's choices: a
          // posting whose type was learnt after it was queued is not applied
          // to when the person did not choose that type.
          {
            const [t] = (await db(`jobs?id=eq.${job.id}&select=employment_type`).catch(() => null)) ?? [];
            const v = employmentVerdict(t?.employment_type ?? [], EMPLOYMENT_WANT.types, EMPLOYMENT_WANT.unknown);
            if (!v.keep) {
              hideJob(job);
              console.log(`    not applying to ${job.title} @ ${job.company ?? "?"}: ${v.why}`);
              await patchJob(job.id, { status: "skipped", skip_reason: v.why }).catch(() => {});
              used("set aside at the last moment: an employment type not chosen");
              taken--;
              continue;
            }
          }
          if (!withinReach(job)) {
            const why =
              job.distance_miles == null
                ? "its distance from home has not been measured yet"
                : `it is ${job.distance_miles} miles away, outside the ${RADIUS}-mile radius`;
            hideJob(job);
            console.log(`    not applying to ${job.title} @ ${job.company ?? "?"}: ${why}`);
            await patchJob(job.id, {
              status: job.distance_miles == null ? "needs_help" : "skipped",
              help_reason: job.distance_miles == null ? "location" : null,
              skip_reason: job.distance_miles == null ? null : `over ${RADIUS} mi`,
              last_error: `Not applied: ${why}.`,
            }).catch(() => {});
            taken--;
            continue;
          }

          BUSY_COMPANIES.add(companyOf(job));
          if (claimedCo) { CLAIMING.delete(claimedCo); claimedCo = null; }
          try {
            await TAG.run(mine, () => JOB_ATS.run(String(job.ats ?? "none"), async () => {
              // Known to the log's net before a word about it is printed.
              hideJob(job);
              console.log(`[${mine}] ${job.title} @ ${job.company ?? "?"}`);
              await heartbeat({ online: true, state: "applying", current_job: job.id });
              // A session another worker has already had verified at this
              // employer, so that the portal does not email a second code.
              const carried = SESSIONS.get(companyOf(job));
              if (carried?.length) await ctx.addCookies(carried).catch(() => {});
              await runOne(ctx, job, mine);
              if ((job.ats ?? "") === "oracle") {
                const kept = (await ctx.cookies().catch(() => [])).filter((c) => /oraclecloud\.com$/i.test(String(c.domain ?? "")));
                if (kept.length) SESSIONS.set(companyOf(job), kept);
              }
            }));
          } finally {
            BUSY_COMPANIES.delete(companyOf(job));
          }

          await new Promise((r) => setTimeout(r, 1200 + Math.random() * 1800));
        }
      } finally {
        await ctx.close().catch(() => {});
      }
    }

    // No single application may hold a worker forever.
    //
    // One Crown Holdings posting took 438 seconds while three others finished
    // in 114 — and a worker stuck on a form that will not complete is a
    // worker not applying to anything. Six minutes is roughly three times
    // the longest application that has ever actually succeeded.
    // Oracle's are the longest forms there are — a code by email, an
    // address looked up box by box, every imported entry opened and saved.
    const JOB_BUDGET_MS = Math.max(60, Number(process.env.JOB_BUDGET_SEC ?? (process.env.ATS_ONLY === "oracle" ? 720 : 420))) * 1000;

    async function runOne(ctx, job, mine) {
      let outcome;
      let budget = null;
      try {
        outcome = await Promise.race([
          applyToJob(ctx, job, p, answers),
          new Promise((resolve) =>
            (budget = setTimeout(
              () => {
                // Given up on: its Submit is never pressed after this
                // (beforeFinalSubmit), and if it was pressed already, the
                // posting is filed as sent and unconfirmed below.
                SUBMIT.abandoned.add(job.id);
                resolve({
                  status: "needs_help",
                  help_reason: "error",
                  note:
                    `Gave up after ${Math.round(JOB_BUDGET_MS / 1000)}s on this form. ` +
                    `It is still being filled when every other application has finished, ` +
                    `which usually means a widget that never settles.`,
                });
              },
              JOB_BUDGET_MS,
            )),
          ),
        ]);
      } catch (e) {
        outcome = { status: "needs_help", help_reason: "error",
                    note: String(e?.message ?? e).slice(0, 300) };
        tally.errors++;
      } finally {
        clearTimeout(budget);
      }
      // Pressed, and then anything but a confirmation (the budget ran out
      // while the page answered, the page closed, it threw): sent and
      // unconfirmed, never an error a later round tries again.
      const pressed = submitPressed(job);
      outcome = settleAfterPress(outcome, pressed);
      // Stopped on a required answer while list questions waited on a free
      // model that had none left to give: said so on the posting, which is
      // offered again once, later (requeueStaleParked). Nothing was guessed.
      {
        const left = AI_LEFT.get(job.id) ?? 0;
        AI_LEFT.delete(job.id);
        if (left && outcome?.status === "needs_help" && outcome.help_reason === "incomplete") {
          outcome = { ...outcome, note: `${AI_SPENT_MARK} ${left} list question(s) needed the free model while every free model was at its limit; none was guessed. ${String(outcome.note ?? "")}`.slice(0, 300) };
          used("posting waiting on the free model allowance");
        }
      }
      // Not in this run's hands at the button (taken back, or given up on):
      // the record is left as the database has it, and nothing was pressed.
      if (outcome.noPatch) {
        console.log(`    -> not pressed, the record left as it is: ${outcome.note}`);
        { const k = jobKey(job); if (k) IN_HAND_JOBS.delete(k); }
        taken--;
        return;
      }
      // Held at the Submit button by STOP, the cap or an unread switch: back
      // in the queue as it was, the attempt not spent, nothing counted as sent.
      if (outcome.heldAtSubmit && outcome.status === "queued" && !DRY_RUN) {
        await patchJob(job.id, { status: "queued", attempts: Math.max(0, (job.attempts ?? 1) - 1), help_reason: null, last_error: outcome.note }).catch(() => {});
        { const k = jobKey(job); if (k) IN_HAND_JOBS.delete(k); }
        taken--;
        console.log(`    -> held at the Submit button (${outcome.heldAtSubmit}): ${outcome.note}`);
        tally.held = (tally.held ?? 0) + 1;
        return;
      }

      // A dry run must leave the queue as it found it. It was parking every
      // job it looked at as needs_help/"dry_run" and spending one of its
      // three attempts, so rehearsing the applier quietly emptied the queue
      // into the backlog — the opposite of a rehearsal.
      const patch = DRY_RUN
        ? { status: "queued", attempts: 0, help_reason: null }
        : { status: outcome.status };
      if (DRY_RUN) REHEARSED.add(job.id);
      if (outcome.status === "applied") {
        patch.applied_at = new Date().toISOString();
        patch.confirm_state = "pending";
        // The employer's page said an application was already there: it is
        // with them, and this round sent nothing. Kept as that on the record
        // (jobs.apply_mode; reporting.mjs sentBy), so it is never counted as
        // an application this engine sent.
        if (!DRY_RUN && foundAlreadyApplied(outcome)) patch.apply_mode = FOUND_APPLIED;
      }
      // Refused by the form on its boxes, the form still standing: nothing
      // went, so the press comes off the record and the posting can be put
      // right and sent (submitgate.mjs). Every other pressed ending keeps it.
      if (!DRY_RUN && pressed && outcome.formRefused === true && SUBMIT.column) patch.submitted_at = null;
      if (!DRY_RUN && outcome.help_reason) patch.help_reason = outcome.help_reason;
      // The mark of a press under way is never left on a record that is
      // not still being pressed (a database without begin_submit).
      if (!DRY_RUN && !outcome.help_reason && pressed) patch.help_reason = null;
      if (!DRY_RUN && outcome.skip_reason) patch.skip_reason = outcome.skip_reason;
      // An outage is not the posting's: the attempt it took is given back,
      // the first time. Met again straight after, it is spent, so a portal
      // that stays down stops being visited after its three.
      if (!DRY_RUN && outcome.portalDown) {
        patch.help_reason = null;
        if (!String(job.last_error ?? "").startsWith(PORTAL_DOWN_NOTE)) patch.attempts = Math.max(0, (job.attempts ?? 1) - 1);
      }
      // The note is kept either way: on a dry run it is the only record of
      // what the applier saw on that form.
      if (outcome.note) patch.last_error = outcome.note;
      // A posting that showed no form a second time, after being offered
      // again: said so on its record, and it is not offered again by a
      // change to the code (requeueStaleParked). Four of one employer's
      // postings opened the same careers page with no form on it, round
      // after round, two minutes each.
      if (!DRY_RUN && outcome.help_reason === "no_form" && /^(Never reached an application form|The page has a form with only)/.test(String(job.last_error ?? ""))) {
        patch.last_error = `${String(outcome.note ?? "").slice(0, 300)} ${NO_FORM_AGAIN}`;
        used("posting that showed no form twice, not offered again");
      } else if (!DRY_RUN && sameStopAgain(job, outcome)) {
        // Any other reason, met again word for word after the posting was
        // offered again: the change did not reach it. Eight UKG boards that
        // take only signed-in applications were tried again after every
        // commit on 28 Nov and stopped at the same wall each time.
        patch.last_error = `${String(outcome.note ?? "").slice(0, 300)} ${NO_FORM_AGAIN}`;
        used("posting that stopped the same way again after a retry, not offered again");
      }
      // An error stopped by a run that knows its Submit was not pressed says
      // so on its record: only such an error is offered again after a change
      // to this program (submitgate.mjs mayOfferAgain).
      if (!DRY_RUN && !pressed && outcome.status === "needs_help" && outcome.help_reason === "error") {
        patch.last_error = `${String(patch.last_error ?? "").slice(0, 420)} ${NOT_PRESSED}`.trim();
      }
      // A form that waits on a default fact held for the person names the
      // fact itself (factgate.mjs FACT_ITEM), which the review shows with
      // the postings it holds up, and whose confirmation sends this back.
      if (patch.last_error && outcome.status === "needs_help" && outcome.help_reason === "incomplete" && HOLD.held.length) {
        const named = noteWithFacts(patch.last_error, (item) => heldFor(item, job));
        if (named !== patch.last_error) {
          patch.last_error = named.slice(0, 600);
          used("posting parked on a default fact held for the person's confirmation");
        }
      }
      // A form that waits on one of the three former defaults names what the
      // person is asked for it (the one missing fact, this posting's own
      // question, their standing choice: intel.mjs), which the review shows
      // and whose answer sends this back; and what they asked to be asked
      // about each time. The form's own lines go with a question about this
      // one application, for the review to offer.
      if (INTEL && patch.last_error && outcome.status === "needs_help" && outcome.help_reason === "incomplete") {
        const { note: named, asked } = parkedOnAsks(patch.last_error, job);
        if (named !== patch.last_error) {
          patch.last_error = named.slice(0, 600);
          used("posting parked on what the person is asked for a former default");
        }
        const withLines = asked.filter((a) => Array.isArray(a?.options) && a.options.length >= 2 && a.perPosting);
        if (withLines.length && !DRY_RUN) await recordUnknowns(withLines.map((a) => ({ question: a.question, type: "select", options: a.options }))).catch(() => {});
      }
      await patchJob(job.id, patch);
      // How the resume sent matched the posting, and the posting's terms it
      // could not honestly show. On its own, so that a panel without these
      // two columns yet loses nothing else.
      const report = ATS_REPORT.get(job.id);
      if (report && !DRY_RUN) {
        await db(`jobs?id=eq.${job.id}`, {
          method: "PATCH", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ ats_match: report.match, ats_gaps: report.gaps }),
        }).catch(() => {});
      }
      ATS_REPORT.delete(job.id);

      // Stalled, at an employer whose portal emails a code for each attempt:
      // no more of its postings in this run.
      if (outcome.status === "needs_help" && CODE_ASKED.has(String(job.company ?? "").toLowerCase().trim())) {
        STALLED_COMPANIES.add(companyOf(job));
        console.log("    this employer's portal emails a code for each attempt and this one stalled; its other postings wait for a later run");
      }
      // A form that stopped two of an employer's applications on something
      // left empty stops the third on the same thing: three postings of one
      // employer each stalled on the same six boxes in a single run.
      if (outcome.status === "needs_help" && outcome.help_reason === "incomplete") {
        const n = (INCOMPLETE_AT.get(companyOf(job)) ?? 0) + 1;
        INCOMPLETE_AT.set(companyOf(job), n);
        if (n >= 2) STALLED_COMPANIES.add(companyOf(job));
      }
      // A portal that met one application with a human check, or with "try
      // again later", meets the next the same way: six of one employer's
      // postings went to the same check in one run, and five of another's
      // to the same refusal. One is enough to know; the rest stay queued for
      // a later run and the time goes to employers that are letting
      // applications through.
      if (outcome.portalDown || (outcome.status === "needs_help" && (outcome.help_reason === "captcha" || /try again later|too many (requests|attempts)|temporarily unavailable/i.test(String(outcome.note ?? ""))))) {
        if (!STALLED_COMPANIES.has(companyOf(job))) console.log("    this employer's portal turned this visit away; its other postings wait for a later run");
        STALLED_COMPANIES.add(companyOf(job));
      }

      // Pressed Submit and saw no confirmation: the employer may well have it.
      if (outcome.status !== "applied" && outcome.help_reason === "unconfirmed") {
        const k = String(job.company ?? job.id ?? "").toLowerCase().trim();
        SENT_TO.set(k, (SENT_TO.get(k) ?? 0) + 1);
      }
      { const k = jobKey(job); if (k) { IN_HAND_JOBS.delete(k); if (outcome.status === "applied" || outcome.help_reason === "unconfirmed") APPLIED_JOBS.add(k); } }
      // What was pressed counts against today's cap whether or not it was
      // confirmed: it may be with the employer.
      if (outcome.status !== "applied" && pressed && outcome.formRefused !== true) sentToday++;
      if (outcome.status === "applied") {
        sentToday++;
        const k = String(job.company ?? job.id ?? "").toLowerCase().trim();
        SENT_TO.set(k, (SENT_TO.get(k) ?? 0) + 1);
      }
      tally[outcome.status] = (tally[outcome.status] ?? 0) + 1;
      // Per posting's own system, as the lane's tried and sent are counted.
      if (outcome.status === "applied" || outcome.status === "needs_help") BY_ATS.outcome(job.ats ?? "none", outcome.status === "applied");
      console.log(`    -> ${outcome.status}${outcome.note ? ": " + outcome.note : ""}`);
      if (outcome.status !== "applied") {
        const origin = originOf(outcome);
        ORIGINS[origin] = (ORIGINS[origin] ?? 0) + 1;
      }
      // One short line for each that stopped, printed last of all, so what
      // stopped a run can be read without reading the run.
      if (outcome.status !== "applied" && outcome.help_reason !== "dry_run") {
        STOPS.push(`${outcome.help_reason ?? outcome.status}: ${String(outcome.note ?? "").split("\n")[0].replace(/^.*?Stopped before clicking:\s*/, "").slice(0, 150)}`);
      }
      recap.push(
        `${outcome.status}${outcome.help_reason ? "/" + outcome.help_reason : ""} | ` +
          `${String(job.company ?? "?").slice(0, 22)} | ${String(outcome.note ?? "").split("\n")[0].slice(0, 170)}` +
          // For an application that went out, the one line that says what
          // it told the employer about where it came from; for one that did
          // not, everything kept.
          (EVIDENCE.get(TAG.getStore()) ?? [])
            .filter((e) => outcome.status !== "applied" || /source trace/.test(e))
            .map((e) => `\n      · ${e}`)
            .join(""),
      );
      EVIDENCE.delete(TAG.getStore());

      await progress(++done, limit, tally);
    }

    const workers = Math.max(1, Math.min(6, Number(process.env.WORKERS ?? 4)));
    console.log(`running ${workers} workers over up to ${limit} job(s)`);
    await Promise.all(Array.from({ length: workers }, (_, n) => worker(n)));
  } finally {
    await browser.close().catch(() => {});
    // The cloud agent runs in bursts rather than continuously, so it reports
    // offline on exit. The panel's "last run" line is the honest signal.
    await heartbeat({ online: false, state: "idle", current_job: null });
    // Read the mailbox now, while the acknowledgements are arriving.
    //
    // Syncing Gmail was something a person had to press, so the receipts for
    // an unattended run sat unread until someone happened to open the panel.
    // The applier is the one thing that knows a submission just went out,
    // and an employer's acknowledgement lands within minutes of it.
    if (tally.applied > 0) {
      const base = (process.env.APP_URL || "https://applynow.lol").replace(/\/+$/, "");
      const key = process.env.ENGINE_API_KEY;
      if (key) {
        await new Promise((r) => setTimeout(r, 20_000)); // let the receipts arrive
        const said = await fetch(`${base}/api/public/email/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-engine-key": key, ...ACT_AS },
          // Sixty messages over a day timed out at a full minute and read
          // nothing. What matters here arrived in the last hour or two.
          body: JSON.stringify({ query: "in:inbox newer_than:3h", max: 25 }),
          signal: AbortSignal.timeout(60_000),
        })
          .then((r) => r.json())
          .catch((e) => ({ error: String(e?.message ?? e).slice(0, 90) }));
        console.log(
          `inbox: ${said?.error ? `sync failed — ${said.error}` : `${said?.stored ?? 0} new message(s)`}`,
        );
      }
    }

    const message =
      `applied ${tally.applied}, need you ${tally.needs_help ?? 0}, skipped ${tally.skipped ?? 0}` +
      (ranOut ? " (stopped on time budget)" : "");
    // What the other lanes of this round have already written about
    // themselves stays: each lane used to write the whole of this over.
    let lanesSoFar = {};
    try { const [cur] = (await db(`runs?id=eq.${run.id}&select=detail`)) ?? []; if (cur?.detail?.lanes && typeof cur.detail.lanes === "object") lanesSoFar = cur.detail.lanes; } catch { /* none read, none kept */ }
    await db(`runs?id=eq.${run.id}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status: "done", processed: tally.applied, errors: tally.errors,
        detail: { ...tally, lanes: lanesSoFar, ...(RESUME_RECORDS.size ? { resumes: recordsForRun(), resume_check: RESUME_CHECK } : {}) }, message, ended_at: new Date().toISOString(),
      }),
    }).catch(() => {});
    if (recap.length) console.log("recap:\n" + recap.map((r) => "  " + r).join("\n"));
    if (Object.keys(ORIGINS).length) console.log(`why each one did not go: ${JSON.stringify(ORIGINS)}`);
    if (LAST_LOOK.resumes) {
      const r = LAST_LOOK.required;
      console.log(`last look at ${LAST_LOOK.resumes} resume(s): ${LAST_LOOK.tidied} tidied, ${LAST_LOOK.ownCovers ?? 0} sent as the person's own because it named more of what was required, ${LAST_LOOK.ownInstead} sent as the person's own because the written one claimed something of its own, ${LAST_LOOK.contactAdded} given an email or phone number; PDFs read back ${LAST_LOOK.pdfRead - LAST_LOOK.pdfBad} of ${LAST_LOOK.pdfRead}${LAST_LOOK.pdfRead ? "" : " (no reader on this machine)"}; named qualifications shown, by this system's own estimate: ${LAST_LOOK.named?.length ? `${Math.round(LAST_LOOK.named.reduce((a, b) => a + b, 0) / LAST_LOOK.named.length)}% on average over ${LAST_LOOK.named.length}, lowest ${Math.min(...LAST_LOOK.named)}%` : "no posting named three"}; all frequent terms of the posting: ${r.length ? `${Math.round(r.reduce((a, b) => a + b, 0) / r.length)}% on average, lowest ${Math.min(...r)}%` : "not measured"}`);
    }
    if (sameJobSkipped) used("same job under another address set aside", sameJobSkipped);
    if (ATS_REPORT.size) used("requirements report kept", ATS_REPORT.size);
    for (const [k, v] of Object.entries(TAILORED)) if (v) used(`resume ${k}`, v);
    {
      const top = Object.entries(COST.dbByTable).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} ${n}`).join(", ");
      const secs = Math.round((Date.now() - COST.started) / 1000);
      const tried = tally.applied + (tally.needs_help ?? 0) + (tally.errors ?? 0);
      console.log(`what this run spent: ${secs}s in all; ${COST.dbCalls} database call(s) taking ${Math.round(COST.dbMs / 1000)}s together (most: ${top}); ${COST.pdfs} PDF(s) written; ${COST.contexts} browser window(s) opened; ${USED["model asked for an answer"] ?? 0} + ${USED["model asked to pick from a list"] ?? 0} question(s) put to the model; ${tried ? `${Math.round(secs / tried)}s per application tried (${tried})` : "no application tried"}`);
      for (const l of phaseSummary()) console.log(l);
    }
    {
      // A run that ends green has only shown that the program ran. This is
      // what it did: how many went, and if none, why — in the terms that
      // say whose move it is.
      const tried = tally.applied + (tally.needs_help ?? 0) + (tally.errors ?? 0);
      const why = Object.entries(ORIGINS).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}`).join(", ");
      console.log(
        `verdict: ${tally.applied} sent of ${tried} tried` +
          (DRY_RUN ? " (a rehearsal: nothing is ever sent)" : "") +
          (tried === 0 ? " - nothing was waiting in this lane" : tally.applied === tried ? "" : ` - did not go: ${why || "not recorded"}`),
      );
    }
    if (HELD_OWN.size) {
      console.log(`held, not opened: ${HELD_OWN.size} posting(s) on an employer's own site, an unknown system${HOLD_SYSTEMS.size ? ` or a system held by name (${[...HOLD_SYSTEMS].join(", ")})` : ""} (OWN_SITE_HOLD, HOLD_SYSTEMS)`);
      used("own-site posting held until outbound protection", HELD_OWN.size);
    }
    if (LAST_LOOK.resumes) used("resume writing and claims checked before sending", LAST_LOOK.resumes);
    console.log(`parts of the engine reached this run: ${Object.keys(USED).length ? JSON.stringify(USED) : "none of the counted ones"}`);
    // Kept, lane by lane, on the round's own record: what each lane did and
    // which parts of the engine it reached. One line in a log is gone with
    // the log; this is what the daily audit adds up, so that "this part
    // exists" and "this part ran" are two different statements.
    try {
      const mine = {
        sent: tally.applied, tried: tally.applied + (tally.needs_help ?? 0) + (tally.errors ?? 0), rehearsal: DRY_RUN,
        secs: Math.round((Date.now() - COST.started) / 1000), parts: { ...USED },
        local_model: Boolean(process.env.LOCAL_AI_URL), stops: { ...ORIGINS },
        // The most memory held, in megabytes: this process's own (not its
        // browser's), and its control group's where the machine says (the
        // browser's with it). Read by agenttrial.mjs.
        peak_mb: peakMemory(),
        // Per posting's own hiring system (lanecount.mjs): tried, sent, and
        // the question and model-request counters. Counts only.
        byAts: BY_ATS.snapshot(),
      };
      // The lanes of a round share one record and finish within seconds of
      // each other, and each writes the record whole: a lane that read it
      // before another's write and wrote after it erased that lane's entry.
      // So: write, wait past the time another lane's read and write take,
      // read back, and write again while this lane's entry is missing.
      const key = laneKey(LANE_NAME, process.env.AP_ACT_AS);
      let kept = false;
      for (let i = 0; i < 5 && !kept; i++) {
        const [cur] = (await db(`runs?id=eq.${run.id}&select=detail`).catch(() => [])) ?? [];
        const detail = cur?.detail && typeof cur.detail === "object" ? cur.detail : {};
        const lanes = detail.lanes && typeof detail.lanes === "object" ? detail.lanes : {};
        lanes[key] = mine;
        await db(`runs?id=eq.${run.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ detail: { ...detail, lanes } }) });
        await new Promise((r) => setTimeout(r, 2500 + Math.floor(Math.random() * 2500)));
        const [back] = (await db(`runs?id=eq.${run.id}&select=detail`).catch(() => [])) ?? [];
        kept = Boolean(back?.detail?.lanes?.[key]);
        if (!kept) console.log(`this lane's entry on the round's record was written over by another lane's; written again (${i + 1})`);
      }
      if (!kept) console.log("this lane's entry on the round's record could not be kept: the audit will not count this lane");
    } catch { /* the log above still says it */ }
    if (STOPS.length) console.log(`what stopped them, one line each:\n${STOPS.map((x) => "  - " + x).join("\n")}`);
    // Pressed, and held at the button: by STOP (not pressed) apart from
    // what was already with the employer before STOP was seen (pressed).
    if (!DRY_RUN) console.log(gateSummary(SUBMIT.counts, SUBMIT.pressedAt, SUBMIT.stopSeenAt));
    // What the window refused and let through off the posting's sites, by kind (outbound.mjs).
    for (const line of outboundLines()) console.log(line);
    if (fenceLine()) console.log(fenceLine());

    // Where things stand, at the end where it is read: what is still waiting
    // within reach and fresh, by portal and by employer, and what has gone
    // out in the last day. Volume is decided by these numbers, and they were
    // only ever printed a thousand lines up.
    try {
      const waiting =
        (await db("jobs?status=eq.queued&select=ats,company,remote,distance_miles,posted_at,attempts&limit=4000").catch(() => null)) ?? [];
      const ready = {};
      const firms = {};
      let spent = 0;
      for (const r of waiting) {
        const near = RADIUS > 0 ? r.remote === true || (r.distance_miles != null && r.distance_miles <= RADIUS) : true;
        if (!near) continue;
        const ats = r.ats ?? "none";
        const fresh = r.posted_at ? r.posted_at >= FRESH_SINCE : ats === "workday";
        if (!fresh) continue;
        if ((r.attempts ?? 0) >= 3) { spent++; continue; }
        ready[ats] = (ready[ats] ?? 0) + 1;
        const k = `${ats}:${String(r.company ?? "?").slice(0, 18)}`;
        firms[k] = (firms[k] ?? 0) + 1;
      }
      const top = Object.entries(firms).sort((x, y) => y[1] - x[1]).slice(0, 24).map(([k, n]) => `${k} ${n}`);
      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      const sent = (await db(`jobs?applied_at=gte.${encodeURIComponent(since)}&select=ats&limit=2000`).catch(() => null)) ?? [];
      const sentBy = {};
      for (const r of sent) sentBy[r.ats ?? "none"] = (sentBy[r.ats ?? "none"] ?? 0) + 1;
      // What is held back, and by what: scored below the auto-apply line,
      // or not yet scored at all.
      const held =
        (await db("jobs?status=in.(review,new)&select=status,ats,remote,distance_miles,posted_at&limit=4000").catch(() => null)) ?? [];
      const waitingOn = {};
      for (const r of held) {
        const near = RADIUS > 0 ? r.remote === true || (r.distance_miles != null && r.distance_miles <= RADIUS) : true;
        const fresh = r.posted_at ? r.posted_at >= FRESH_SINCE : (r.ats ?? "") === "workday";
        const k = `${r.status}${near && fresh ? " in reach and fresh" : near ? " in reach, older" : " out of reach or unmeasured"}`;
        waitingOn[k] = (waitingOn[k] ?? 0) + 1;
      }
      console.log(`standing: ready to apply within ${RADIUS} mi and fresh ${JSON.stringify(ready)}; out of attempts ${spent}`);
      console.log(`standing: not queued ${JSON.stringify(waitingOn)}`);
      console.log(`standing: ${Object.keys(firms).length} employers waiting; the largest holds ${top.length ? Math.max(...Object.values(firms)) : 0} postings`);
      console.log(`standing: sent in the last 24h ${sent.length} ${JSON.stringify(sentBy)}; today's cap ${dailyCap}`);
      console.log(`standing: resumes this run — ${TAILORED.already} already written for their posting, ${TAILORED.written} written now, ${TAILORED.arranged} arranged for their posting without the model, ${TAILORED.general} sent the general resume`);
      if (RESUME_CHECK.passed + RESUME_CHECK.failed + RESUME_CHECK.unchecked) console.log(`resume read-back (resumeverify.mjs): ${RESUME_CHECK.passed} passed, ${RESUME_CHECK.failed} failed, ${RESUME_CHECK.unchecked} not checked; ${RESUME_CHECK.repaired} repaired, ${RESUME_CHECK.own} sent as the person's own${TAILORED.premium ? `; ${TAILORED.premium} written on the person's own key` : ""}`);
      if (sameJobSkipped) console.log(`standing: ${sameJobSkipped} posting(s) set aside as a job already applied to under another address`);
      console.log(
        `standing: per employer in the last 24h — ${SENT_TO.size} employers, counts ${JSON.stringify(
          [...SENT_TO.values()].sort((x, y) => y - x).slice(0, 14),
        )} (limit ${PER_EMPLOYER_DAILY})`,
      );
    } catch (e) {
      console.log(`standing: could not be read — ${String(e?.message ?? e).slice(0, 80)}`);
    }
    console.log(message);
  }

  // Leave deliberately.
  //
  // Every run sat for five to seven minutes after its last line before the
  // step ended — 17:47:52 to 17:53:18 on one, 17:38:44 to 17:45:41 on the
  // next. The work was done and written; node simply would not exit, because
  // a job abandoned by the JOB_BUDGET race keeps running. Promise.race does
  // not cancel the loser, so a timed-out job carries on through its own
  // retries and waits against a closed browser, holding the event loop with
  // nothing left to accomplish.
  //
  // Everything that matters is awaited above: the run row, the heartbeat, the
  // mailbox read. So the honest end of this script is here, and the varying
  // length of those tails is what says the cause is abandoned work rather
  // than a fixed timeout somewhere. Eight scheduled runs a day were each
  // paying six idle minutes for it.
  process.exit(0);
};

// The self-test imports this file to run applyToJob against fixture pages,
// and must not start a real run by doing so.
if (process.env.APPLY_SELFTEST !== "1") main();

export { applyToJob, resumeHtml, renderResumePdf, ensureTailored, readPosting, PRINTED };
// The answering rules, for the checks (unit.mjs) and nothing else.
export { answerQuestion, fieldValue, lastResort, defaultYesNo, forPosting, agentAnswerer, bestOption };
// The fall-back reader as the applier wires it, for the checks (agentbench.mjs): the real window, upload, gate and counts, without the engine's own pass before it.
export { agentFallback, fallbackTakes };
/** What this process has counted so far (the lane record's parts), for the checks. */
export const usedParts = () => ({ ...USED });
