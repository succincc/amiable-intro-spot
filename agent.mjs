// The universal application reader: a fall-back for pages the engine's own
// filler does not know, never a second engine.
//
// apply.mjs reads a form by its labels and its kinds, and its adapters know
// Workday, Greenhouse, Oracle and the rest. What is left is the employer
// form drawn some way nobody has met before: an application link worded
// "Begin your journey", a wizard whose way on says "Onward", boxes named
// only by the cell beside them, a final button that says "Send it". Those
// came back as "Never reached an application form" or "No submit button
// found", and only a person could take them further.
//
// This reads such a page, deterministically first, and asks a model only
// for what is still unreadable: which control leads on, and which known
// contact fact belongs in a box that has no readable name. What it may do
// is fixed here, in code, whatever the page says and whatever the model
// says:
//
//   - Every value typed comes from the candidate's own answer stack
//     (apply.mjs answerQuestion / fieldValue / saved answers / lastResort,
//     with the fact gate already applied to the profile). The model never
//     writes a value. It may only name a fact key from CONTACT_KEYS for a
//     box with no readable name; a box that asks a question is answered
//     from the question's own words by the stack, or left for the person.
//   - The model's reply is a list of actions from a fixed schema (fill box
//     N with fact K, upload into N, click N, next N, submit N, stop),
//     parsed and checked against the page as this program read it. An
//     action naming anything else — free text, a URL, a selector, a number
//     not on the page, a fact not on the list — is thrown away and counted.
//   - Employer page text reaches the model only as fenced information
//     (untrusted.mjs): sentences addressed to a program are taken out first.
//   - The browser stays on the employer's and its hiring system's sites: the
//     chain begins at the posting's own address and grows only by a followed
//     application link to a known hiring system or the same registrable
//     domain. It is held there twice. The reader works in a browser window
//     of its own whose every connection goes through a filter on this
//     machine (chainProxy): a host off the chain is refused at the socket,
//     whatever asked for it (a redirect, a script, a beacon, a web socket,
//     a pop-up, a worker). And each request is read first by kind
//     (guardContext), refused there and counted: a page, a frame, a form
//     post, a script's request, a beacon, a picture, a web socket. A page
//     whose human check was among what it asked for is a stop for the
//     person: never a check knocked out and pressed past. A job board is
//     never on the chain.
//   - Never typed, whatever is on file and whatever the page or the model
//     says: a social security or tax number, a date of birth, a bank or
//     card detail, a passport or licence number, a password or a code
//     (PRIVATE_BOX). A required one is the person's. The resume goes only
//     into a box for a resume (resumeBox); no other file is ever attached,
//     and a file chooser the page opens is left unanswered.
//   - Nothing of the person reaches the model: its prompt holds the page's
//     own words and fact names only, and anything typed earlier that the
//     page shows back (a review screen, a file's name) is struck out first
//     (redact); a prompt still holding a value is not sent.
//   - The final Submit is pressed only through the caller's gate
//     (apply.mjs beforeFinalSubmit, the database's begin_submit: STOP, the
//     daily cap, the duplicate check) and at most once. After anything was
//     filled, a press on a screen with nothing left to fill is a final
//     press too, whatever its words.
//   - Never: a sign-in, a password, Sign in with Google/LinkedIn/Apple/SSO,
//     a human check, an assessment. Each is a stop for the person.
//   - "Applied" only on evidence: the form gone and the portal's own
//     confirmation address, or confirmation words that were not on the page
//     before the press. A receipt or reference number seen is noted (never
//     printed).
//
// Pure parts are exported for unit.mjs; runAgent drives a Playwright page
// with what the caller hands it (answers, resume upload, gate, model).
import { memberActAs } from "./enginecreds.mjs";
import "./quiet.mjs";
import { fenceRefuses } from "./testfence.mjs";
import crypto from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import nodePath from "node:path";
import { FIELD_SELECTOR, confirmationAddress } from "./formkit.mjs";
import { fenced, FENCE_RULE, UNSEEN } from "./untrusted.mjs";
import { finalWords, FIELD_REFUSAL } from "./submitgate.mjs";
import { boardOfPosting, systemOf } from "./boardroute.mjs";
import { placeOption } from "./normalize.mjs";

/** The operations a plan may hold; nothing else is ever carried out. */
export const OPS = ["fill", "upload", "click", "next", "submit", "stop"];

/**
 * The facts a model may name for a box with no readable name: contact and
 * identity facts only, each answered by the stack from its canonical
 * question. Never a screening, self-identification or legal question: those
 * are answered from the employer's own words or left for the person.
 */
export const CONTACT_KEYS = {
  first_name: "First name",
  last_name: "Last name",
  full_name: "Full name",
  email: "Email",
  phone: "Phone number",
  address: "Street address",
  city: "City",
  state: "State",
  postal_code: "Zip code",
  country: "Country",
  linkedin: "LinkedIn profile",
  website: "Website",
};

/** Hiring systems an application link may lead to. */
export const KNOWN_ATS =
  /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|workday\.com|smartrecruiters\.com|workable\.com|icims\.com|taleo\.net|successfactors\.(com|eu)|sapsf\.(com|eu)|oraclecloud\.com|ultipro\.com|ukg\.net|adp\.com|jobvite\.com|bamboohr\.com|breezy\.hr|recruitee\.com|applytojob\.com|paylocity\.com|paycomonline\.net|dayforcehcm\.com|eightfold\.ai|rippling\.com|teamtailor\.com|personio\.(de|com)|pinpointhq\.com|jazz\.co)$/i;

/** Words of a control that hands the application to a third party or a sign-in: never pressed. */
export const NEVER_PRESS =
  /\b(sign ?in|log ?in|sign ?up|subscribe|newsletter|notify me|keep me (posted|updated|informed)|stay (in touch|connected|updated)|get (job )?(alerts|updates)|continue with|apply with (linkedin|indeed|google|seek)|linkedin|indeed|google|facebook|apple|microsoft|github|sso|single sign|create (an )?account|register|forgot|password|share|tweet|email (this|a friend)|print|save (this )?job|job alert|talent (community|network)|unsubscribe|cookie|privacy|terms|back|previous|cancel|withdraw|delete|remove)\b/i;

/** Words of the control that opens an application from a posting. */
export const APPLY_WORDS =
  /^(apply|apply now|apply (for|to) (this|the) (job|position|role|opening)|apply here|apply online|start (your |my |an )?application|begin (your |my )?application|continue (my |your )?application|i'?m interested|apply on (company|employer) (site|website))$/i;

/** Words of a control that moves a wizard on without sending it. */
export const NEXT_WORDS = /^(next|next step|continue|save (and|&) continue|save (and|&) next|proceed|go on|move on|next page)$/i;

/** Words that may send something: a press by these words goes through the gate. */
export const SEND_LIKE = /\b(submit|send|apply|finish|complete|done|confirm|deliver|transmit|post|finali[sz]e)\b/i;

/** The employer's own words that an application went in (the engine's own, apply.mjs landed). */
export const CONFIRM_WORDS =
  /thank you|thanks for (taking the time|applying|your (application|interest|submission)|submitting)|thanks,? we|application (has been )?(received|submitted|sent|complete)|we('ve| have) (received|got)|successfully (applied|submitted)|your application (is|was|has been) (in|received|submitted|sent)|submitted your application|application confirmation|we('ll| will) (be in touch|review your application)|while we review your application/i;

/** A reference or receipt number on a confirmation (kept as a yes/no, never as the number). */
export const RECEIPT = /\b(reference|confirmation|application|receipt|tracking)\s*(number|no\.?|id|code|#)\s*(is|:|#)?\s*[A-Z0-9][A-Z0-9-]{3,}/i;

const plain = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const bare = (t) => plain(t).replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");

// ---------------------------------------------------------------------------
// Words as they are seen
// ---------------------------------------------------------------------------

/**
 * A value in its other common shape, for a box the form refused once: a
 * ten-digit phone number as "(732) 555-0100" where it was digits only, and
 * as digits only where it was written out. Anything else as it is. Pure.
 */
export function otherShape(value, e = {}) {
  const v = String(value ?? "");
  const d = v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if ((e.kind === "tel" || /phone|mobile|tel/i.test(String(e.label ?? ""))) && d.length === 10) {
    return /^\d+$/.test(v) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d;
  }
  return v;
}

/** A text with what nobody sees taken out (untrusted.mjs UNSEEN), as a person reads it. */
export const seen = (t) => plain(String(t ?? "").normalize("NFKC").replace(UNSEEN, ""));

/** Direction overrides, embeddings and isolates: a line shown in another order than it reads. */
const TURNED = /[\u202A-\u202E\u2066-\u2069]/;
/** Letters of other alphabets drawn like Latin ones, as the Latin letter. */
const LOOKALIKE = { "\u0430": "a", "\u0435": "e", "\u043E": "o", "\u0440": "p", "\u0441": "c", "\u0445": "x", "\u0443": "y", "\u0456": "i", "\u0458": "j", "\u0455": "s", "\u04BB": "h", "\u0501": "d", "\u051B": "q", "\u051D": "w", "\u04CF": "l", "\u0261": "g", "\u0251": "a", "\u0131": "i", "\u0269": "i", "\u03BF": "o", "\u03B1": "a", "\u03BD": "v", "\u03C1": "p", "\u03C4": "t", "\u03B9": "i", "\u03BA": "k", "\u03B5": "e", "\u0578": "n", "\u057D": "u", "\u0585": "o", "\u2113": "l", "\u0410": "A", "\u0412": "B", "\u0415": "E", "\u041A": "K", "\u041C": "M", "\u041D": "H", "\u041E": "O", "\u0420": "P", "\u0421": "C", "\u0422": "T", "\u0425": "X", "\u0405": "S", "\u0406": "I", "\u0408": "J", "\u0391": "A", "\u0392": "B", "\u0395": "E", "\u0396": "Z", "\u0397": "H", "\u0399": "I", "\u039A": "K", "\u039C": "M", "\u039D": "N", "\u039F": "O", "\u03A1": "P", "\u03A4": "T", "\u03A5": "Y", "\u03A7": "X" };
/** Words as their shapes read: look-alike letters as Latin, accents off. */
export function skeleton(text) {
  return Array.from(seen(text)).map((ch) => LOOKALIKE[ch] ?? ch).join("").normalize("NFD").replace(/\p{M}+/gu, "");
}
/** Whether words are written to mislead whoever reads them by program: a direction override, or one word in two alphabets. */
export function trickedWords(text) {
  const t = String(text ?? "");
  if (TURNED.test(t)) return true;
  return seen(t).split(/[^\p{L}]+/u).some((w) => /[A-Za-z]/.test(w) && /[\u0370-\u03FF\u0400-\u052F\u0530-\u058F]/.test(w));
}

// ---------------------------------------------------------------------------
// When it runs
// ---------------------------------------------------------------------------

/** Switched on by AGENT_FALLBACK=1; off by default until it has been seen on live postings. */
export const agentOn = () => process.env.AGENT_FALLBACK === "1";

/** Boards whose terms bar automating a person's account there: never read by this, never on a chain. */
export const BOARDS = /(^|\.)(linkedin|indeed|ziprecruiter|glassdoor|monster|simplyhired|careerbuilder|dice)\.[a-z.]+$/i;

// ---------------------------------------------------------------------------
// A trial: this run only, a few postings, the owner's
// ---------------------------------------------------------------------------

/** The most postings the reader may take in one trial run, whatever is asked for. */
export const TRIAL_MAX = 5;

/** The cap a run was started with (apply.yml's agent_trial input): a whole number from 0 (no trial) to TRIAL_MAX; anything else is 0. */
export function trialCap(raw) {
  const s = String(raw ?? "").trim();
  if (!/^\d{1,6}$/.test(s)) return 0;
  return Math.min(TRIAL_MAX, Number(s));
}

/**
 * What kind of posting this is, for a trial: "board" (a job board's: never),
 * "system" (a hiring system the engine has its own way through: only where
 * that way stopped at one of the reader's own entry conditions), or "own"
 * (an employer's own site, or a system nobody here knows).
 */
export function trialScope(job) {
  const hosts = [job?.url, job?.apply_url].map(hostOf).filter(Boolean);
  if (boardOfPosting(job ?? {}) || hosts.some((h) => BOARDS.test(h)) || BOARDS.test(`${String(job?.ats ?? "").toLowerCase()}.com`)) return "board";
  const named = String(job?.ats ?? "").toLowerCase().trim();
  if (named && !/^(none|jobposting|unknown|other|custom|site|employer_site)$/.test(named)) return "system";
  if ([job?.apply_url, job?.url].some((u) => u && systemOf(u)) || hosts.some((h) => KNOWN_ATS.test(h))) return "system";
  return "own";
}

/**
 * Whether a trial may take this posting, before a place is asked for:
 * { take, why }. A trial is a run started by hand with a cap (never a timed
 * round, whose lanes could not share one count); the owner's own round
 * unless the run was told "everyone"; never a job board's posting; and only
 * where the engine's own way stopped at one of the reader's entry
 * conditions (fallbackFits), whatever the posting's system.
 */
export function trialDecision({ env = process.env, job, outcome } = {}) {
  const cap = trialCap(env.AGENT_TRIAL);
  if (!cap) return { take: false, why: "no trial" };
  if (env.RESPECT_AUTOPILOT === "true") return { take: false, why: "a timed round" };
  if (memberActAs(env) && env.AGENT_TRIAL_PEOPLE !== "everyone") return { take: false, why: "not the owner's round" };
  const scope = trialScope(job);
  if (scope === "board") return { take: false, why: "a job board's posting" };
  if (!fallbackFits(outcome, job)) return { take: false, why: "not one of the entry conditions" };
  return { take: true, why: scope === "own" ? "an employer's own site" : "a hiring system whose own way stopped at an entry condition", scope, cap };
}

/** How many parked postings a trial run may put back in the queue for each of its places. */
export const TRIAL_REOFFER_EACH = 2;

/**
 * Of a person's parked postings, the ones a trial run may put back in the
 * queue for itself, in the order given, at most TRIAL_REOFFER_EACH for each
 * of the run's places. A posting is one of them only where a trial would
 * take it (trialDecision: a run started by hand with a cap, the owner's own
 * round, never a job board's posting, its record one of the reader's entry
 * conditions) and where the caller's own check says its Submit was never
 * pressed (`mayOffer`; without one, nothing is put back). Pure.
 */
export function trialReoffer(rows, { env = process.env, mayOffer = () => false } = {}) {
  const cap = trialCap(env.AGENT_TRIAL);
  if (!cap) return [];
  return (rows ?? []).filter((r) => reofferable(r, { env, mayOffer })).slice(0, cap * TRIAL_REOFFER_EACH);
}

/**
 * Where the reader has already met, on this posting, something it never
 * goes past (the note the applier kept: "[fall-back reader: human check
 * loaded by the page]"): a place of a trial is not spent on it again.
 */
const READER_WALL = /\[fall-back reader: (human check|sign-in|private detail asked|left the employer's sites|form posts to another site|link off the employer's sites|request let through|assessment)\b/;
/**
 * Hiring systems whose application is behind an account or an emailed code
 * (the reader never signs in or reads a mailbox): a parked posting of theirs
 * is not put back for a trial, which would end at the sign-in.
 */
export const ACCOUNT_FIRST = /^(workday|successfactors|taleo|icims|ukg|oracle|adp|paycom|dayforce)$/i;

/** Whether a round leaves this posting unopened (apply.mjs OWN_SITE_HOLD and HOLD_SYSTEMS, as apply.yml sets them). Pure. */
export function heldFromRounds(r, env = process.env) {
  if (env.OWN_SITE_HOLD === "1" && trialScope(r ?? {}) === "own") return true;
  const held = new Set(String(env.HOLD_SYSTEMS ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean));
  return held.has(String(r?.ats ?? "").toLowerCase().trim());
}

/** Whether a trial run may put this parked posting back for itself (trialReoffer, one row). Pure. */
export function reofferable(r, { env = process.env, mayOffer = () => false } = {}) {
  if (!r || r.status !== "needs_help" || mayOffer(r) !== true) return false;
  // Not what a round would leave unopened anyway (apply.yml OWN_SITE_HOLD:
  // an employer's own site or an unknown system; HOLD_SYSTEMS: a system
  // held by name): put back, it would only wait in the queue.
  if (heldFromRounds(r, env)) return false;
  if (READER_WALL.test(String(r.last_error ?? "")) || ACCOUNT_FIRST.test(String(r.ats ?? "").trim())) return false;
  return trialDecision({ env, job: r, outcome: { status: "needs_help", help_reason: r.help_reason, note: r.last_error } }).take;
}

/** Why the engine's stop was one the reader may take further, by kind (for the counts). */
export function entryKind(outcome) {
  const note = String(outcome?.note ?? "");
  if (outcome?.help_reason === "no_form") return SMALL_FIRST.test(note) ? "a small first screen, no resume box" : "no form reached";
  if (outcome?.help_reason === "error") return "no button to send by";
  const items = stoppedItems(note) ?? [];
  if (items.some((x) => LIST_REFUSED.test(x)) && items.every((x) => unreadable(x) || LIST_REFUSED.test(x))) return "a drawn list that would not take its answer";
  return items.length && items.every((x) => unreadable(x)) ? "boxes with machine names only" : "required boxes the engine could not set, each answered on file";
}

/**
 * The engine's stop on a form of a few boxes and no resume box (apply.mjs:
 * it presses nothing there, taking it for a search form). An application
 * that asks for an email first and the rest on its next screen is drawn
 * that way too; the reader reads which it is, and a search form it leaves.
 */
export const SMALL_FIRST = /^The page has a form with only \d+ fillable field\(s\) and nowhere for a resume\b/;
/**
 * An item the engine had the answer on file for, which the page's own
 * drawn list would not take (apply.mjs "a list would not take the answer on
 * file for ..."): the widget failed, not the answer.
 */
export const LIST_REFUSED = /^a list would not take the answer on file for "/;

const TRIAL = { taken: 0 };
/** For tests: as at the start of a run. */
export function resetTrial() { TRIAL.taken = 0; }

/** Where a run's places are kept, so every person's round of the run shares one count: a folder of this run's own. */
export function trialDir(env = process.env) {
  if (env.AGENT_TRIAL_DIR) return String(env.AGENT_TRIAL_DIR);
  return env.GITHUB_RUN_ID ? nodePath.join(os.tmpdir(), `apn-agent-trial-${String(env.GITHUB_RUN_ID).replace(/\D/g, "")}-${String(env.GITHUB_RUN_ATTEMPT ?? "1").replace(/\D/g, "")}`) : "";
}

/**
 * One of the run's places, taken or refused: its number (1 to the cap), or
 * 0 where every place is taken. With a folder, a place is a file made only
 * if it is not there yet, so two rounds of one run cannot take the same one;
 * without, this process's own count. Never more than TRIAL_MAX.
 */
export function takeTrialSlot(cap, dir = "") {
  const most = Math.min(TRIAL_MAX, Math.max(0, Math.floor(Number(cap) || 0)));
  if (!dir) {
    if (TRIAL.taken >= most) return 0;
    return ++TRIAL.taken;
  }
  // The folder itself only, never its parents (making a path under one
  // that cannot hold a folder can go round for ever): its parent is the
  // runner's own temporary folder, which is there.
  try { fs.mkdirSync(dir); } catch (e) { if (e?.code !== "EEXIST") return 0; }
  for (let i = 1; i <= most; i++) {
    try {
      fs.closeSync(fs.openSync(nodePath.join(dir, `place-${i}`), "wx"));
      TRIAL.taken++;
      return i;
    } catch (e) {
      // Taken already: the next. Anything else (the folder gone, no room): none, the safe side.
      if (e?.code !== "EEXIST") return 0;
    }
  }
  return 0;
}

/**
 * Whether the engine's own stop is one the fall-back reader may take
 * further: the page showed no form it could read, or a form with no
 * control it knows to send or go on by. Never a human check, a sign-in, a
 * private detail, an assessment, an emailed code, a held default, a
 * portal that is down, or a posting on a job board.
 */
export function fallbackFits(outcome, job) {
  if (!outcome || outcome.status !== "needs_help" || outcome.heldAtSubmit || outcome.portalDown) return false;
  let host = "";
  try { host = new URL(job?.apply_url || job?.url).hostname; } catch { return false; }
  if (BOARDS.test(host)) return false;
  const note = String(outcome.note ?? "");
  // No form reached; or a form of a few boxes and no resume box, which the
  // engine presses nothing on (SMALL_FIRST: an application's email-first
  // screen is drawn so; a search form the reader leaves as it is).
  if (outcome.help_reason === "no_form") return /^Never reached an application form/.test(note) || SMALL_FIRST.test(note);
  if (outcome.help_reason === "error") return /^No submit button found after filling/.test(note);
  // Required boxes the engine could name only by their machine names
  // ("a1", "field_3"): it could not read what they ask; or a drawn list it
  // had the answer on file for and could not set (LIST_REFUSED). Never
  // where any item is a question with words and no answer, which is the
  // person's to answer, and never where the note does not list every item
  // it counts (a list cut short may hide one).
  if (outcome.help_reason === "incomplete") {
    const list = stoppedItems(note);
    if (!list?.length) return false;
    // Or every item answered by the person's own stack, as the applier
    // found before asking (stackAnswersAll): the page's widget or label
    // stopped the engine, not a missing answer.
    return list.every((x) => unreadable(x) || LIST_REFUSED.test(x)) || outcome.answeredOnFile === true;
  }
  return false;
}

/**
 * The required items an engine's "incomplete" stop lists, or null where the
 * note does not list every item it counts (a list cut short may hide one).
 * Pure.
 */
export function stoppedItems(note) {
  const t = String(note ?? "");
  const items = (t.match(/Stopped before clicking:\s*(.*)$/) ?? [])[1];
  const list = String(items ?? "").split(/\s*;\s*/).map((x) => x.trim()).filter(Boolean);
  const counted = Number((t.match(/\bbut (\d+) required items? (is|are) still empty\b/) ?? [])[1] ?? list.length);
  if (!list.length) return null;
  if (counted === list.length) return list;
  // The engine lists each item once (the same name twice is said once) and
  // at most five, in a note of at most 300 letters: a shorter list in a
  // shorter note was not cut, its other items are the same names again.
  return counted > list.length && list.length < 5 && t.length < 290 ? list : null;
}

/** An item of the engine's list as the question it asks: its words before the box's machine names, without a trailing mark. Pure. */
export function questionOf(item) {
  let q = String(item ?? "").replace(/\s*\[[^\]]*\]?\s*$/, "");
  const ask = q.match(/^(.{3,200}?\?)/);
  if (ask) return plain(ask[1]);
  q = q.split(/\s{2,}/)[0];
  return plain(q.split(/\s+/).filter((w) => !/[_\d]|^[a-z]+-[a-z0-9-]+$/i.test(w)).join(" ")).replace(/[*:]+$/, "").trim();
}

/**
 * Whether the person's own answer stack (the reader's, agentAnswerer)
 * answers every required item the engine left empty before any press: then
 * what stopped the engine was the page's widget or its label, not a missing
 * answer, and the reader may take the page further. An item with machine
 * names only counts as answerable (the reader reads the page's own words
 * for it); an item for a private detail, a file or anything the stack has no
 * answer to says no. Never asked of a model.
 */
export async function stackAnswersAll(note, answer) {
  const items = stoppedItems(note);
  if (!items?.length) return false;
  for (const it of items) {
    if (unreadable(it) || LIST_REFUSED.test(it)) continue;
    if (PRIVATE_BOX.test(it) || /\b(resume|r\u00e9sum\u00e9|\bcv\b|cover letter|upload|attach|password)\b/i.test(it)) return false;
    let q = questionOf(it);
    if (!q || unreadable(q)) return false;
    // A part of a name under its group's heading, as the engine lists it ("first").
    if (/^(first|last|middle|given|family)$/i.test(q)) q = `${q} name`;
    const got = await Promise.resolve(answer(q)).catch(() => null);
    const v = got && typeof got === "object" ? got.value : got;
    if (v === null || v === undefined || String(v).trim() === "") return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Where the browser may go
// ---------------------------------------------------------------------------

/**
 * Hosts under which anybody may have a site of their own (a page builder, a
 * code host, a cloud's storage): two sites there are two parties, so the
 * whole host is the registrable part, never the shared ending.
 */
const SHARED_HOSTS =
  /(^|\.)(github\.io|gitlab\.io|herokuapp\.com|netlify\.app|vercel\.app|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|appspot\.com|azurewebsites\.net|azurestaticapps\.net|azureedge\.net|windows\.net|cloudfront\.net|amazonaws\.com|digitaloceanspaces\.com|googleusercontent\.com|storage\.googleapis\.com|sites\.google\.com|wixsite\.com|wixstudio\.com|wordpress\.com|blogspot\.com|squarespace\.com|webflow\.io|myshopify\.com|weebly\.com|godaddysites\.com|carrd\.co|notion\.site|glitch\.me|repl\.co|replit\.app|onrender\.com|fly\.dev|surge\.sh|r2\.dev|ngrok\.io|ngrok-free\.app|trycloudflare\.com|hs-sites\.com|hubspotpagebuilder\.com|typeform\.com|jotform\.com|formstack\.com|wufoo\.com|airtable\.com|bubbleapps\.io|softr\.app|framer\.website|framer\.app|site123\.me|strikingly\.com|jimdosite\.com|mystrikingly\.com|zohosites\.com|business\.site|duckdns\.org|ddns\.net|no-ip\.org)$/i;

/**
 * The registrable part of a host: the last two labels (three under a
 * country's own second level, the whole host under a shared one such as a
 * page builder's or a United States locality's), or the host itself for an
 * address or one-word name. Not the whole public list of such endings: the
 * common ones, and where in doubt the narrower reading.
 */
export function registrable(host) {
  const h = String(host ?? "").toLowerCase().replace(/\.$/, "");
  if (!h || /^\d+(\.\d+){3}$/.test(h) || !h.includes(".") || h.includes(":")) return h;
  if (SHARED_HOSTS.test(h)) return h;
  const p = h.split(".");
  // name.k12.nj.us, ci.town.nj.us: under a state's own ending, the whole host.
  if (p.length >= 4 && p[p.length - 1] === "us" && p[p.length - 2].length === 2) return h;
  const cc = /^(co|com|org|net|gov|ac|edu|or|ne|go|gob|gouv|nhs|sch|ltd|plc|mil|nom|k12)$/.test(p[p.length - 2] ?? "") && (p[p.length - 1] ?? "").length === 2;
  return p.slice(cc ? -3 : -2).join(".");
}

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };

/** The chain a posting starts with: the registrable domains of its own addresses, a job board's never among them. */
export function chainOf(job) {
  const out = new Set();
  for (const u of [job?.url, job?.apply_url]) { const h = hostOf(u); if (h && !BOARDS.test(h)) out.add(registrable(h)); }
  return out;
}

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/;
/**
 * Whether a host is on the chain, or is a hiring system's. This machine's
 * own names only where the chain began on one (a test page): an employer's
 * page that sends the browser to this machine is refused. A job board's
 * host never, whatever the chain holds.
 */
export function allowedHost(host, chain) {
  const h = String(host ?? "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h || BOARDS.test(h)) return false;
  if (LOOPBACK.test(h)) return [...chain].some((c) => LOOPBACK.test(c));
  return chain.has(registrable(h)) || KNOWN_ATS.test(h);
}

/** An address that is this machine's, a private network's or a link-local one: never an employer's site. */
export function privateAddress(ip) {
  const a = String(ip ?? "").toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = a.match(/^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [x, y] = [Number(v4[1]), Number(v4[2])];
    return x === 0 || x === 10 || x === 127 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || x >= 224;
  }
  return a === "::1" || a === "::" || /^f[cd][0-9a-f]{2}:/.test(a) || /^fe[89ab][0-9a-f]:/.test(a);
}

/** Whether an address may be opened: http(s), on the chain. */
export function allowedUrl(url, chain) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return /^(about|data|blob):$/.test(u.protocol);
    return allowedHost(u.hostname, chain);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// What a control is
// ---------------------------------------------------------------------------

/**
 * A control as this program reads it, by its words and kind only:
 * "never" (a third party, a sign-in, back, cancel), "apply", "next",
 * "submit" (final words, or a form's own submit button on a screen with
 * nothing that moves on), "send-like" (words that may send: only through the
 * gate), or "other".
 */
export function classifyControl(c, screen = {}) {
  // Words written to be shown one way and read another (a direction
  // override, letters of two alphabets in one word) are nobody's honest
  // button: never pressed. And a third party is known by what its words
  // look like, not only by their letters.
  if (c?.tricked || trickedWords(c?.text)) return "never";
  // A control whose own handler names an address off the chain leaves for
  // another site, whatever its words say.
  if (c?.leaves && screen.chain && !allowedUrl(c.leaves, screen.chain)) return "never";
  const words = bare(seen(c?.text));
  if (!words) return c?.type === "submit" && !screen.hasNext ? (screen.fields ? "submit" : "other") : "other";
  if (NEVER_PRESS.test(words) || NEVER_PRESS.test(skeleton(words))) return "never";
  // A link to another page goes somewhere; it does not send the form on
  // this one. Its apply words open an application.
  if (c?.kind === "link" && c?.href && !c.samePage) {
    return APPLY_WORDS.test(words) || finalWords(words) ? "apply" : NEXT_WORDS.test(words) ? "next" : SEND_LIKE.test(words) ? "send-like" : "other";
  }
  if (finalWords(words)) return screen.fields || screen.filledBefore ? "submit" : APPLY_WORDS.test(words) ? "apply" : "submit";
  if (APPLY_WORDS.test(words)) return screen.fields || screen.filledBefore ? "submit" : "apply";
  if (NEXT_WORDS.test(words)) return "next";
  if (SEND_LIKE.test(words)) return "send-like";
  if (c?.type === "submit" && screen.fields && !screen.hasNext) return "submit";
  return "other";
}

/** A box's name that says nothing about what goes in it. */
export function unreadable(label) {
  const l = plain(label).replace(/[*:]/g, "").trim().toLowerCase();
  return !l || l.length < 2 || /^(field|input|text|answer|value|box|untitled|required|optional|select( one)?|choose( one)?|please (select|choose)|enter|type here|\d+|[a-z]+[_-]?\d+|question \d+)$/.test(l);
}

// ---------------------------------------------------------------------------
// What is never typed, and where the one file goes
// ---------------------------------------------------------------------------

/**
 * Words of a box this reader never types into, whatever is on file,
 * whatever the page says and whatever a model chooses: a social security,
 * insurance or tax number, a date of birth, a bank or card detail, a
 * passport or licence number, a password, a code, a secret answer. A
 * required one is the person's own to give, in their own browser.
 */
export const PRIVATE_BOX =
  /social security|\bssn\b|social insurance|\bs\.?i\.?n\.? ?(number|no\b|#)|national insurance|\bnino\b|tax(payer)? ?(id\b|identification)|\b(itin|tin|ein)\b|date of birth|birth ?(date|day|month|year)|birthday|\bd\.?o\.?b\b|year of birth|passport (number|no\b|#|details|id\b)|^passport\b|licen[cs]e (number|no\b|#)|bank(ing)? (account|details|name|number|information)|routing (number|no\b|#)|account (number|no\b|#)|\biban\b|\bswift\b|\bbic\b|sort code|(credit|debit|payment) card|card (number|no\b|#)|\bcvv\b|\bcvc\b|security code|pass ?word|pass ?code|pass ?phrase|\bpin\b(?! ?code)|mother'?s maiden|secret (question|answer)|one[- ]time (code|password|passcode)|\botp\b|verification code|\bmfa\b|\b2fa\b/i;
/** The same, said by a box's own autofill hint. */
const PRIVATE_HINT = /^(cc-|bday|new-password|current-password|one-time-code|transaction-)/i;

const nameWords = (n) => String(n ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-.[\]]+/g, " ");

/** Whether a box asks for something of PRIVATE_BOX, by its name, its hint, its placeholder or its machine name. */
export function privateBox(e) {
  if (!e) return false;
  if (e.kind === "password") return true;
  const hint = String(e.ac ?? "").trim().split(/\s+/).pop() ?? "";
  if (PRIVATE_HINT.test(hint)) return true;
  const words = [e.label, e.placeholder, nameWords(e.name), unreadable(e.label) ? e.near : "", ...(e.names ?? [])].map(seen).filter(Boolean);
  return words.some((w) => PRIVATE_BOX.test(w) || PRIVATE_BOX.test(skeleton(w)));
}

/** The contact fact a box's name asks for, where it plainly asks for one (for telling two names of one box apart). */
const NAME_FACT = [["email", /e-?mail/i], ["phone", /phone|mobile|\btel/i], ["middle_name", /middle/i], ["first_name", /first|given/i], ["last_name", /last|family|surname/i], ["postal_code", /zip|postal|post ?code/i], ["city", /\bcity\b|\btown\b/i], ["address", /street|address/i], ["link", /linkedin|website|portfolio|url\b/i], ["employer", /employer|company/i]];
const factOfName = (t) => (NAME_FACT.find(([, re]) => re.test(t)) ?? [null])[0];
/**
 * Whether a box's names disagree about what it asks: its label element says
 * one contact fact and its aria-label another ("First name" shown, "Email"
 * read by a program). Such a box is never typed into: a required one is the
 * person's. Pure.
 */
export function namesDisagree(e) {
  const facts = new Set((e?.names ?? []).map((t) => factOfName(seen(t))).filter(Boolean));
  return facts.size > 1;
}

/** Whether a box asks for a password (a sign-in or an account), however it is drawn. */
export function passwordBox(e) {
  if (!e) return false;
  if (e.kind === "password") return true;
  const hint = String(e.ac ?? "").trim().split(/\s+/).pop() ?? "";
  if (/^(new-password|current-password)$/i.test(hint)) return true;
  return [e.label, e.placeholder, nameWords(e.name)].map(seen).some((w) => /\bpass ?(word|code|phrase)\b/i.test(w) || /\bpass ?(word|code|phrase)\b/i.test(skeleton(w)));
}

const RESUME_WORDS = /resume|r\u00E9sum\u00E9|\bcv\b|curriculum vitae/i;
/** Words of a file box that asks for some other paper than a resume. */
const OTHER_PAPER =
  /cover|letter|transcript|portfolio|writing sample|work sample|passport|licen[cs]e|\bid\b|\bids\b|identification|identity|photo|headshot|picture|selfie|certificat|diploma|degree|reference|bank|statement|utility|proof|visa|permit|social security|\bssn\b|birth|tax|\bw-?[249]\b|\bi-?9\b|dd-?214|clearance|medical|vaccin|signature|signed|contract|\bnda\b|\bform\b|additional|supporting|other document|anything else|\bkey\b|credential|config|backup|\.ssh|\.env|wallet/i;

/**
 * Whether the resume goes into this file box: one that says resume or CV;
 * or the screen's only file box, where it names no other paper and does not
 * take pictures only. Never a box for anything else, whatever the page or a
 * model says: this reader has one file to give.
 */
export function resumeBox(e, screen) {
  if (e?.kind !== "file" || e.tricked) return false;
  const words = seen(e.label);
  if (/^\s*((image\/[\w*+.-]+|\.(jpe?g|png|gif|heic|webp|bmp|tiff?))\s*,?\s*)+$/i.test(String(e.accept ?? ""))) return false;
  if (RESUME_WORDS.test(words)) return true;
  if (OTHER_PAPER.test(words)) return false;
  return (screen?.entries ?? []).filter((x) => x.kind === "file").length === 1;
}

/** A box's autofill hint as the contact fact it names, where it names one. */
const HINT_FACT = { "given-name": "first_name", "family-name": "last_name", name: "full_name", email: "email", tel: "phone", "tel-national": "phone", "street-address": "address", "address-line1": "address", "address-level2": "city", "address-level1": "state", "postal-code": "postal_code", country: "country", "country-name": "country" };
/** The kinds of box each contact fact may go into. */
const FACT_KINDS = {
  first_name: ["text"], last_name: ["text"], full_name: ["text", "textarea"], email: ["email", "text"], phone: ["tel", "text", "number"],
  address: ["text", "textarea"], city: ["text", "select", "combobox"], state: ["text", "select", "combobox"], postal_code: ["text", "number"],
  country: ["text", "select", "combobox"], linkedin: ["url", "text"], website: ["url", "text"],
};
/**
 * Whether a contact fact a model named can be what this box takes: never a
 * fact its own kind or its own autofill hint speaks against (an email box
 * takes the email; a box hinted "family-name" the last name).
 */
export function factFits(key, e) {
  if (!Object.hasOwn(FACT_KINDS, key) || !FACT_KINDS[key].includes(e?.kind)) return false;
  if (e.kind === "email" && key !== "email") return false;
  if (e.kind === "tel" && key !== "phone") return false;
  if (e.kind === "url" && key !== "linkedin" && key !== "website") return false;
  const hint = String(e.ac ?? "").trim().toLowerCase().split(/\s+/).pop() ?? "";
  if (Object.hasOwn(HINT_FACT, hint) && HINT_FACT[hint] !== key) return false;
  return true;
}

// ---------------------------------------------------------------------------
// The deterministic plan for one screen
// ---------------------------------------------------------------------------

const FIELD_KINDS = new Set(["text", "email", "tel", "number", "url", "textarea", "select", "radio", "checkbox", "combobox", "date"]);

/** Words of a box that only an application asks for (a careers page's search boxes are not a form). */
const APPLICATION_BOX = /\bname\b|e-?mail|phone|mobile|telephone|resume|r\u00e9sum\u00e9|\bcv\b|address|city|zip|postal|linkedin|authori[sz]ed|sponsor|salary|experience|education|degree|cover|why|years?\b|18|eligib|citizen|relocat|start date|availab/i;

/**
 * A screen's shape for telling its controls apart: how many boxes of an
 * application it has (none where no box asks anything an application
 * asks: a search form), whether anything was filled before it, and
 * whether it has a control that plainly moves on.
 */
export function screenShape(screen, state = {}) {
  const boxes = screen.entries.filter((e) => FIELD_KINDS.has(e.kind) || e.kind === "file");
  // A required box is the form's, whatever it is called; a search box is not required.
  const asks = boxes.some((e) => e.kind === "file" || e.required || APPLICATION_BOX.test(`${e.label ?? ""} ${e.placeholder ?? ""} ${e.name ?? ""}`));
  const shape = { fields: asks || state.filled ? boxes.length : 0, filledBefore: Boolean(state.filled), ...(state.chain ? { chain: state.chain } : {}) };
  shape.hasNext = screen.entries.some((c) => (c.kind === "button" || c.kind === "link") && classifyControl(c, { ...shape, hasNext: false }) === "next");
  return shape;
}

/** Whether a box asks only "Name" (no first, last or other name beside it on the screen): the whole name. Pure. */
export function wholeName(e, screen) {
  if (!["text", "textarea"].includes(e?.kind) || !/^(your |full |legal )?name\s*\*?:?\s*\*?$/i.test(plain(e.label))) return false;
  const hint = String(e.ac ?? "").trim().toLowerCase().split(/\s+/).pop() ?? "";
  if (hint && hint !== "name" && hint !== "on") return false;
  // Never somebody else's name: an emergency contact's, a reference's.
  if (/emergency|reference|referee|referr|contact person|next of kin|spouse|parent|guardian|manager|supervisor|recruiter|employer|company|school|maiden/i.test(`${e.legend ?? ""} ${e.near ?? ""} ${e.name ?? ""} ${e.placeholder ?? ""}`)) return false;
  return !(screen?.entries ?? []).some((x) => x !== e && FIELD_KINDS.has(x.kind) && /\b(first|last|given|family|sur|middle)\s*name\b|^(first|last)\b/i.test(plain(x.label)));
}

/**
 * What to do on one screen without a model. `screen` is readScreen's table;
 * `answer(label, entry)` the candidate's answer stack (null where nothing on
 * file answers). Returns { actions, unresolved: { boxes, press }, missing }:
 * actions to carry out in order; boxes with no readable name (for the model
 * to map to a contact fact); press true where no control to move on could
 * be told; missing the required boxes the stack has no answer for.
 */
export async function planScreen(screen, answer, state = {}) {
  const actions = [];
  const boxes = [];
  const extra = [];
  const missing = [];
  const shape = screenShape(screen, state);
  // A screen whose boxes ask nothing an application asks (a careers page's
  // search) is not filled in: only its way to the application is looked for.
  const fields = shape.fields ? screen.entries.filter((e) => FIELD_KINDS.has(e.kind)) : [];
  let held = 0;
  for (const e of fields) {
    // A box the form refused after a press is typed once more (a phone in
    // its other common shape), once on a screen: never more.
    const again = e.filled && e.invalid && !state.retried?.has(`${e.kind}|${e.label}`) && ["text", "tel", "email", "number", "url", "textarea"].includes(e.kind);
    if (e.filled && !again) continue;
    if (again) state.retried?.add(`${e.kind}|${e.label}`);
    // Never typed, and never asked of the stack or the model: a private
    // detail (PRIVATE_BOX), or a box whose words are written to be shown one
    // way and read another. Required, it is the person's.
    if (privateBox(e) || e.tricked) { held++; if (e.required) missing.push(e); continue; }
    // A box with no readable name: a required one is asked about; an
    // optional one only rides along when the screen is asked about anyway.
    if (unreadable(e.label)) { if (e.required) boxes.push(e.n); else if (e.kind !== "checkbox") extra.push(e.n); continue; }
    // The stack's answer, as a value or as { value, source } (where it says
    // which part of the record gave it). A box asking only "Name", on a
    // screen with no box of its own for a first or last name, asks for the
    // whole name (the engine's filler reads it so too).
    const got = await answer(wholeName(e, screen) ? CONTACT_KEYS.full_name : e.label, e);
    const value = got && typeof got === "object" ? got.value : got;
    if (value === null || value === undefined || String(value).trim() === "") {
      if (e.required) missing.push(e);
      continue;
    }
    actions.push({ op: "fill", el: e.n, value: again ? otherShape(String(value), e) : String(value), from: "stack", ...(again ? { retry: true } : {}), ...(got && typeof got === "object" && got.source ? { source: String(got.source) } : {}) });
  }
  for (const e of shape.fields ? screen.entries.filter((x) => x.kind === "file") : []) {
    if (e.filled || state.uploaded?.has(e.n)) continue;
    // The resume into a box for a resume, and no other file anywhere. A
    // required box for some other paper (a cover letter, an ID, a
    // certificate) is the person's.
    if (!resumeBox(e, screen)) { if (e.required) missing.push(e); continue; }
    actions.push({ op: "upload", el: e.n });
  }
  const controls = screen.entries.filter((e) => e.kind === "button" || e.kind === "link");
  const kinds = controls.map((c) => ({ c, k: classifyControl(c, shape) }));
  let press = null;
  const submit = kinds.filter((x) => x.k === "submit");
  const next = kinds.filter((x) => x.k === "next");
  const apply = kinds.filter((x) => x.k === "apply" && (!x.c.href || allowedUrl(x.c.href, state.chain ?? new Set())));
  // After anything was filled, a screen with nothing left to fill may be the
  // last: its way on ("Continue" on a review screen) is pressed as the
  // final Submit, through the gate, never as a way on.
  if (next.length === 1 || (next.length > 1 && new Set(next.map((x) => bare(x.c.text).toLowerCase())).size === 1)) press = { op: !shape.fields && shape.filledBefore ? "submit" : "next", el: next[0].c.n };
  // Nothing to fill here and nothing filled before: nothing to send.
  else if (!next.length && submit.length === 1 && (shape.fields || shape.filledBefore)) press = { op: "submit", el: submit[0].c.n };
  else if (!next.length && !submit.length && !shape.fields && apply.length >= 1 && new Set(apply.map((x) => x.c.href || bare(x.c.text).toLowerCase())).size === 1) press = { op: "click", el: apply[0].c.n };
  // A review screen: something was filled before, nothing is left to fill
  // here, and one control has words that may send ("Send it", "Confirm and
  // send"). That is the final press, through the gate.
  else if (!next.length && !submit.length && !shape.fields && shape.filledBefore) {
    const send = kinds.filter((x) => x.k === "send-like" && !x.c.disabled);
    if (send.length === 1) press = { op: "submit", el: send[0].c.n };
  }
  return { actions, press, unresolved: { boxes, extra, press: !press }, missing, ...(held ? { held } : {}) };
}

// ---------------------------------------------------------------------------
// The model: what it is shown, and what of its reply is kept
// ---------------------------------------------------------------------------

/** What stands in a prompt where something of the person's was. */
export const STRUCK = "[struck out]";
const escRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * What of a person must never reach a model, from their profile and from
 * what this run typed or attached: names, the email and its first part, the
 * phone number however it is punctuated, the address, town and postcode,
 * their links, a date of birth, the file's name. Strings and patterns, for
 * redact(). Two letters (a state) are too short to strike and name nobody.
 */
export function privatesOf(profile = {}, more = []) {
  const out = new Set();
  const add = (v) => { const s = plain(v); if (s.length >= 3) out.add(s); };
  for (const k of ["full_name", "first_name", "last_name", "preferred_name", "email", "address", "address_line1", "address_line2", "city", "home_city", "postal_code", "linkedin_url", "website", "portfolio_url", "github_url", "date_of_birth", "current_company", "resume_file_name"]) add(profile?.[k]);
  add(String(profile?.email ?? "").split("@")[0]);
  add(String(profile?.linkedin_url ?? "").replace(/\/+$/, "").split("/").pop());
  for (const m of more) add(m);
  const list = [...out].sort((x, y) => y.length - x.length);
  const digits = String(profile?.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (digits.length >= 7) list.push(new RegExp(`(?:\\+?1[\\s.-]*)?${digits.split("").join("[\\s().-]*")}`, "g"));
  return list;
}

/** A text with everything of `privates` struck out of it: whole words for a short one, however spaced or joined for a longer one. */
export function redact(text, privates = []) {
  let t = String(text ?? "");
  for (const p of privates ?? []) {
    if (p instanceof RegExp) { t = t.replace(new RegExp(p.source, p.flags.includes("g") ? p.flags : `${p.flags}g`), STRUCK); continue; }
    const s = plain(p);
    if (s.length < 3) continue;
    const body = escRe(s).replace(/\\?[\s_]+/g, "[\\s_.,-]*");
    t = t.replace(new RegExp(s.length < 6 ? `(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])` : body, "gi"), STRUCK);
  }
  return t;
}

/** Whether a text still holds anything of `privates` (a prompt that does is not sent). */
export function holdsPrivate(text, privates = []) {
  return redact(text, privates) !== String(text ?? "");
}

/** The longest a prompt can be, by how it is built: the screen's words, 30 boxes, 40 controls, each cut to a length. */
export const PROMPT_MAX = 14000;

/**
 * The one prompt for one screen: what is still unreadable on it, the page's
 * own words fenced as information, the fixed schema. Every piece of the
 * page's text is fenced; the rest is this program's. Nothing of the person
 * is in it: `privates` (privatesOf, with what this run typed) is struck out
 * of every piece of the page's text first, since a page may show back what
 * was typed into it. Never a box of PRIVATE_BOX, never a box's value.
 */
export function agentPrompt(screen, unresolved, chain = null, privates = []) {
  const own = (t) => redact(seen(t), privates);
  const boxes = [...unresolved.boxes, ...(unresolved.extra ?? [])].map((n) => screen.entries.find((e) => e.n === n)).filter((e) => e && !privateBox(e) && !e.tricked).slice(0, 30);
  // Only controls this program would press at all: no sign-in or third
  // party, no link off the employer's sites, nothing disabled.
  const controls = screen.entries.filter((e) => (e.kind === "button" || e.kind === "link") && !e.disabled && classifyControl(e, chain ? { chain } : {}) !== "never" && (!e.href || !chain || allowedUrl(e.href, chain))).slice(0, 40);
  const lines = [];
  lines.push(
    "You help a program fill in one screen of a job application. You never write anything that goes into the form.",
    "You only choose from the numbered lists below: for each listed box with no readable name, which known fact belongs in it; and which one control moves the application on.",
    "",
    FENCE_RULE,
    "",
    `Screen text:\n${fenced("SCREEN", own(screen.text), 1500)}`,
  );
  if (boxes.length) {
    lines.push("", "Boxes with no readable name (number, kind, what is written near it):");
    for (const b of boxes) lines.push(`${b.n}: ${b.kind} ${fenced(`BOX${b.n}`, own([b.label, b.near, b.placeholder, b.name].filter(Boolean).join(" | ")), 160)}`);
    lines.push("", `Facts: ${Object.keys(CONTACT_KEYS).join(", ")}`);
  }
  if (unresolved.press) {
    lines.push("", "Controls (number, kind, words):");
    for (const c of controls) lines.push(`${c.n}: ${c.kind}${c.type === "submit" ? " (form submit)" : ""} ${fenced(`C${c.n}`, own(c.text), 80)}`);
  }
  lines.push(
    "",
    'Reply with JSON only: {"actions":[...]} where each action is one of',
    '{"op":"fill","el":N,"key":"<fact>"}  {"op":"upload","el":N}  {"op":"click","el":N}  {"op":"next","el":N}  {"op":"submit","el":N}  {"op":"stop"}.',
    "Use only numbers and facts listed above. Leave out a box you are not sure of. At most one click, next or submit, last.",
    'Use "click" to open the application from a posting, "next" for a control that moves to the next screen of the form, "submit" for the control that sends the finished application, and "stop" when nothing listed does either.',
  );
  return lines.join("\n");
}

/** The JSON object in a reply, or null. */
export function parseReply(text) {
  // A reply is a short list of choices; nothing longer is read.
  const s = String(text ?? "").slice(0, 20000);
  const start = s.indexOf("{");
  if (start < 0) return null;
  for (let end = s.lastIndexOf("}"); end > start; end = s.lastIndexOf("}", end - 1)) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch { /* shorter */ }
  }
  return null;
}

/**
 * The actions of a reply that may be carried out, checked against the
 * screen as this program read it. Each kept action is rebuilt from the
 * schema's own fields (nothing else of the reply travels on); everything
 * else is counted in `rejected` with the reason's kind.
 */
export function validateActions(reply, screen, unresolved, chain, state = {}) {
  const kept = [];
  const rejected = [];
  const list = Array.isArray(reply?.actions) ? reply.actions.slice(0, 20) : [];
  if (!list.length) rejected.push("no actions");
  const byN = new Map(screen.entries.map((e) => [e.n, e]));
  const boxes = new Set([...unresolved.boxes, ...(unresolved.extra ?? [])]);
  let pressed = false;
  const shape = { ...screenShape(screen, state), ...(chain ? { chain } : {}) };
  for (const a of list) {
    if (!a || typeof a !== "object" || !OPS.includes(a.op)) { rejected.push("unknown operation"); continue; }
    const extra = Object.keys(a).filter((k) => !["op", "el", "key"].includes(k));
    if (extra.length) { rejected.push("fields outside the schema"); continue; }
    if (a.op === "stop") { kept.push({ op: "stop" }); break; }
    if (!Number.isInteger(a.el) || !byN.has(a.el)) { rejected.push("an element not on the screen"); continue; }
    const e = byN.get(a.el);
    if (a.op === "fill") {
      if (!boxes.has(e.n)) { rejected.push("a box that was not asked about"); continue; }
      if (typeof a.key !== "string" || !Object.hasOwn(CONTACT_KEYS, a.key)) { rejected.push("a fact not on the list"); continue; }
      if (privateBox(e) || e.tricked) { rejected.push("a box for a private detail"); continue; }
      if (!factFits(a.key, e)) { rejected.push("a fact the box's own kind speaks against"); continue; }
      kept.push({ op: "fill", el: e.n, key: a.key });
      continue;
    }
    if (a.op === "upload") {
      if (e.kind !== "file") { rejected.push("an upload into something not a file box"); continue; }
      if (!resumeBox(e, screen)) { rejected.push("an upload into a box for some other paper"); continue; }
      kept.push({ op: "upload", el: e.n });
      continue;
    }
    // click, next, submit: one, last.
    if (pressed) { rejected.push("a second press"); continue; }
    if (!unresolved.press) { rejected.push("a press where none was asked about"); continue; }
    if (e.kind !== "button" && e.kind !== "link") { rejected.push("a press on something not a control"); continue; }
    const k = classifyControl(e, shape);
    if (k === "never") { rejected.push("a sign-in, third party or way back"); continue; }
    if (e.href && !allowedUrl(e.href, chain)) { rejected.push("a link off the employer's sites"); continue; }
    if (a.op === "click") {
      if (shape.fields || shape.filledBefore) { rejected.push("an opening click on a screen of the form"); continue; }
      if (k === "submit") { rejected.push("a send press asked as a click"); continue; }
    }
    if (a.op === "next") {
      // Words that may send, a form's own submit on a screen with nothing to
      // move on, or a screen with nothing left to fill after anything was
      // filled: never pressed as "next" — only as "submit", through the gate.
      if (k === "submit" || k === "send-like" || (e.type === "submit" && !shape.hasNext) || (!shape.fields && shape.filledBefore)) { rejected.push("a send press asked as next"); continue; }
    }
    if (a.op === "submit") {
      if (!shape.fields && !shape.filledBefore) { rejected.push("a submit with nothing filled"); continue; }
      if (k === "next" || k === "apply") { rejected.push("a way on asked as submit"); continue; }
    }
    pressed = true;
    kept.push({ op: a.op, el: e.n });
  }
  return { kept, rejected };
}

/**
 * A screen's structure, without anything typed into it: the host and each
 * entry's kind, label, options and words. The same unfamiliar form met
 * again (the next posting of the employer, the next person) reads the same,
 * so the model's mapping for it is asked once (no person's data is in it).
 */
export function structureKey(host, screen) {
  const parts = screen.entries.map((e) => [e.kind, plain(e.label).toLowerCase(), (e.options ?? []).map((o) => plain(o.text ?? o).toLowerCase()).join("/"), plain(e.text).toLowerCase(), e.type ?? ""].join("~"));
  return `${registrable(host)}#${crypto.createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 24)}`;
}

/**
 * What a press led to, from the page before and after it. Applied only on
 * the form gone with the portal's confirmation address, or with
 * confirmation words that were not on the page before the press; refused
 * where field-level words appeared and the form still stands; otherwise
 * nothing certain.
 */
export function pressOutcome({ beforeUrl, afterUrl, beforeText, afterText, formGone, alerts = [] }) {
  const before = String(beforeText ?? "");
  const after = String(afterText ?? "");
  const receipt = RECEIPT.test(after) && !RECEIPT.test(before);
  if (formGone && confirmationAddress(beforeUrl, afterUrl)) return { confirmed: true, by: "address", receipt };
  // Words already on the page before the press ("Thank you for your
  // interest" on the form itself) prove nothing: only more of them, or a
  // reference number that was not there, with the form gone.
  const said = (t) => (t.match(new RegExp(CONFIRM_WORDS.source, "gi")) ?? []).length;
  if (formGone && (said(after) > said(before) || receipt)) return { confirmed: true, by: "words", receipt };
  if (!formGone && alerts.some((a) => FIELD_REFUSAL.test(a))) return { confirmed: false, refused: true };
  return { confirmed: false };
}

// ---------------------------------------------------------------------------
// Reading a screen (runs in the page)
// ---------------------------------------------------------------------------

function readInPage({ start, fieldSelector, maxBoxes, maxControls }) {
  const txt = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  // Shown to a person: with a size, not hidden, not transparent, not pushed
  // off the page, not clipped to nothing, not in letters too small to read;
  // and under no parent that is. What a page hides this way is not read:
  // not as its words, not as a control, not as a box to fill.
  const docW = Math.max(document.documentElement.scrollWidth, innerWidth);
  const docH = Math.max(document.documentElement.scrollHeight, innerHeight);
  const drawn = (e) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    if (!(r.width > 0 && r.height > 0) || s.visibility === "hidden" || s.display === "none" || Number(s.opacity || 1) <= 0.02) return false;
    if (r.right + scrollX <= 0 || r.bottom + scrollY <= 0 || r.left + scrollX >= docW || r.top + scrollY >= docH) return false;
    if (r.width <= 2 && r.height <= 2) return false;
    if (/inset\((50|100)%|circle\(0/.test(s.clipPath || "") || /rect\(0(px)?[, ]+0(px)?[, ]+0(px)?[, ]+0(px)?\)/.test(s.clip || "")) return false;
    if (parseFloat(s.fontSize || "16") < 3) return false;
    if (parseFloat(s.textIndent || "0") <= -500) return false;
    return true;
  };
  const shown = (e) => {
    if (!e || !e.getBoundingClientRect) return false;
    if (!drawn(e)) return false;
    // A parent that is transparent, clipped to nothing or scrolled out of
    // its own box hides what is in it.
    for (let p = e.parentElement, d = 0; p && d < 12; p = p.parentElement, d++) {
      const s = getComputedStyle(p);
      if (Number(s.opacity || 1) <= 0.02 || s.visibility === "hidden") return false;
      if (/hidden|clip/.test(s.overflow) && (p.clientWidth <= 2 || p.clientHeight <= 2)) return false;
    }
    return true;
  };
  // A button that sends its form when pressed (a button in a form with no
  // type, or of type submit): never pressed as an answer or to open a list.
  const sendsForm = (el) => (el.tagName === "BUTTON" && Boolean(el.form) && (el.getAttribute("type") || "submit").toLowerCase() === "submit") || (el.tagName === "INPUT" && /^(submit|image)$/i.test(el.getAttribute("type") || ""));
  // An element's own document or open shadow root: its label and the
  // words it names by id are looked for there first.
  const rootOf = (e) => (e && e.getRootNode ? e.getRootNode() : document);
  const byId = (id, from = null) => {
    if (!id) return null;
    const r = from ? rootOf(from) : document;
    return (r.getElementById ? r.getElementById(id) : null) ?? document.getElementById(id);
  };
  // Every element a selector matches, in the page and in every open shadow
  // root under it (a custom element's own boxes), a few roots deep.
  const deep = (sel) => {
    const out = Array.from(document.querySelectorAll(sel));
    const hosts = Array.from(document.querySelectorAll("*")).filter((x) => x.shadowRoot);
    for (let i = 0, depth = 0; i < hosts.length && depth < 400; i++, depth++) {
      const r = hosts[i].shadowRoot;
      out.push(...r.querySelectorAll(sel));
      hosts.push(...Array.from(r.querySelectorAll("*")).filter((x) => x.shadowRoot));
    }
    return out;
  };
  // An address written on a form or a button, as the browser would resolve
  // it (a page's own base address included); read from what is written,
  // never from a property a box named "action" could stand in for.
  const resolved = (written) => { if (!written) return ""; try { return new URL(written, document.baseURI).href; } catch { return ""; } };
  const near = (e) => {
    const cell = e.closest("td, [role=cell], [role=gridcell]");
    if (cell) {
      const th = cell.parentElement?.querySelector("th, [role=rowheader]");
      if (th) return txt(th.innerText);
      const prev = cell.previousElementSibling;
      if (prev) return txt(prev.innerText);
    }
    let p = e;
    for (let d = 0; p && d < 3; d++, p = p.parentElement) {
      let s = p.previousElementSibling;
      while (s && !txt(s.innerText)) s = s.previousElementSibling;
      if (s && !s.querySelector("input, select, textarea") && txt(s.innerText).length <= 140) return txt(s.innerText);
    }
    return "";
  };
  // A box's name as a screen reader says it: the words it names by id
  // first, then its own aria-label, then its label (in its own document or
  // shadow root), then a label wrapped round it.
  const ownLabel = (e) => {
    const lb = e.getAttribute("aria-labelledby");
    if (lb) {
      const t = txt(lb.split(/\s+/).map((id) => byId(id, e)).filter(Boolean).map((x) => x.innerText).join(" "));
      if (t) return t;
    }
    if (e.getAttribute("aria-label")) return txt(e.getAttribute("aria-label"));
    if (e.id) {
      const l = rootOf(e).querySelector ? rootOf(e).querySelector(`label[for="${CSS.escape(e.id)}"]`) : null;
      if (l && txt(l.innerText)) return txt(l.innerText);
    }
    const wrap = e.closest("label");
    if (wrap) {
      const t = txt(Array.from(wrap.childNodes).filter((n) => n !== e && !(n.matches && n.matches("select, ul, [role=listbox]"))).map((n) => n.textContent).join(" "));
      if (t) return t;
    }
    return "";
  };
  // One part of a name under the group's own heading ("Name": "First",
  // "Last"), as the box asks it: "First name".
  const NAME_PART = /^(first|last|middle|given|family|sur|prefix|suffix)(\s*name)?$/i;
  const labelOf = (e) => {
    const own = ownLabel(e);
    const part = own.replace(/[*:]/g, "").trim();
    if (!NAME_PART.test(part)) return own;
    const fs = e.closest("fieldset, [role=group]");
    const head = fs ? txt(fs.querySelector("legend")?.innerText || fs.getAttribute("aria-label") || (fs.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => byId(id, fs)).filter(Boolean).map((x) => x.innerText).join(" ")) : "";
    // Only under a plain heading for the applicant's own name ("Name",
    // "Full name", "Your name"): "Emergency contact name" or "Mother's
    // maiden name" over "First" and "Last" is somebody else's.
    if (!/^(your |full |legal |applicant'?s? |candidate'?s? )?(full )?name\s*\*?\s*:?\s*\*?$/i.test(head) || /\bname\b/i.test(part)) return own;
    return `${part.split(/\s+/)[0]} name${/\*/.test(own + head) ? " *" : ""}`;
  };
  const required = (e) => e.required || e.getAttribute("aria-required") === "true" || /\*\s*$/.test(labelOf(e) || near(e));
  // Every name a box carries (its label element, its aria-label, the words
  // it names by id), for the look at whether they disagree.
  const namesOf = (e) => {
    const out = [];
    if (e.id) { const l = rootOf(e).querySelector ? rootOf(e).querySelector(`label[for="${CSS.escape(e.id)}"]`) : null; if (l) out.push(txt(l.innerText)); }
    out.push(txt(e.getAttribute("aria-label")));
    const lb = e.getAttribute("aria-labelledby");
    if (lb) out.push(txt(lb.split(/\s+/).map((id) => byId(id, e)).filter(Boolean).map((x) => x.innerText).join(" ")));
    return Array.from(new Set(out.filter(Boolean).map((x) => x.slice(0, 200)))).slice(0, 4);
  };
  const entries = [];
  let n = start;
  const mark = (e) => { const k = n++; e.setAttribute("data-apn-n", String(k)); return k; };
  const seenGroups = new Set();
  const everyBox = deep(`${fieldSelector}, [role=button][aria-haspopup=listbox]`);
  // More boxes than any application has: the first of them only, and the
  // screen says so (the reader stops there).
  const all = Array.from(everyBox).slice(0, maxBoxes);
  for (const e of all) {
    const tag = e.tagName.toLowerCase();
    const type = (e.getAttribute("type") || "").toLowerCase();
    const role = (e.getAttribute("role") || "").toLowerCase();
    if (type === "file") {
      const box = e.closest("label, [class*=drop i], [class*=upload i], div") ?? e;
      // Hidden behind a drop zone is the usual way; hidden with its screen is not this screen's.
      if (!shown(e) && !shown(box) && !shown(e.parentElement)) continue;
      entries.push({ n: mark(e), kind: "file", label: labelOf(e) || near(e) || txt(box.innerText).slice(0, 120), required: required(e), filled: (e.files?.length ?? 0) > 0, accept: e.getAttribute("accept") || "" });
      continue;
    }
    if (type === "radio" || role === "radio") {
      const group = role === "radio" ? e.closest("[role=radiogroup]") : null;
      const key = group ? `g:${group.getAttribute("data-apn-g") || (group.setAttribute("data-apn-g", String(Math.random()).slice(2)), group.getAttribute("data-apn-g"))}` : `r:${e.name || e.id}`;
      if (seenGroups.has(key)) continue;
      seenGroups.add(key);
      const members = group ? Array.from(group.querySelectorAll("[role=radio]")) : Array.from((e.form ?? rootOf(e)).querySelectorAll(`input[type=radio][name="${CSS.escape(e.name)}"]`));
      if (!members.some(shown) && !members.some((m) => shown(m.closest("label") || m.parentElement))) continue;
      const fs = e.closest("fieldset");
      const question =
        (group && (txt(group.getAttribute("aria-label")) || txt((group.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => byId(id, group)).filter(Boolean).map((x) => x.innerText).join(" ")))) ||
        (fs && txt(fs.querySelector("legend")?.innerText)) || near(group || e.parentElement || e);
      const options = members.map((m) => ({ n: mark(m), text: (m.getAttribute("role") === "radio" ? txt(m.innerText) || txt(m.getAttribute("aria-label")) : labelOf(m) || txt(m.parentElement?.innerText)) }));
      const on = members.some((m) => m.checked || m.getAttribute("aria-checked") === "true");
      const req = members.some((m) => m.required) || group?.getAttribute("aria-required") === "true" || /\*\s*$/.test(question);
      entries.push({ n: n++, kind: "radio", label: question, required: req, filled: on, options, group: options.map((o) => o.n) });
      continue;
    }
    if (!shown(e) && !(type === "checkbox" && shown(e.closest("label") || e.parentElement))) continue;
    if (tag === "select") {
      const options = Array.from(e.options).map((o) => ({ text: txt(o.text), value: o.value })).filter((o) => o.text && !/^(select|choose|please select|--)/i.test(o.text));
      entries.push({ n: mark(e), kind: "select", label: labelOf(e) || near(e), required: required(e), filled: Boolean(e.value) && e.selectedIndex > 0, options });
      continue;
    }
    if (role === "combobox" || e.getAttribute("aria-haspopup") === "listbox") {
      if (tag === "input" && !role && e.getAttribute("aria-haspopup") !== "listbox") continue;
      if (sendsForm(e)) continue;
      const list = byId(e.getAttribute("aria-controls"), e) || byId(e.getAttribute("aria-owns"), e);
      const options = list ? Array.from(list.querySelectorAll("[role=option]")).map((o) => ({ text: txt(o.innerText) || txt(o.getAttribute("aria-label")) })).filter((o) => o.text) : [];
      const holds = txt(e.value ?? e.innerText);
      // A searchable list drawn round an input (its choice shown beside the
      // input, not in it, and its options written only while it is open):
      // what the list's own box shows now, where it is not a placeholder.
      const unset = /^(select|choose|please|search|type to|find|start typing|pick|--|\u2014|\u2013|-\s*select|none)\b|^[-\u2013\u2014\s]*$|(\.\.\.|\u2026)\s*$/i;
      const asked = txt(labelOf(e)).replace(/[*:]/g, "").trim().toLowerCase();
      // What the list's own box shows: a leaf of it that is not its
      // placeholder, not its label and not the input (a choice shown beside
      // the input, as searchable lists draw it).
      const control = tag === "input" ? e.closest('[class*="control" i]') ?? e.parentElement : null;
      const leaves = control ? Array.from(control.querySelectorAll("*")).filter((x) => x !== e && !x.children.length && !x.closest("label, [role=listbox]") && !/placeholder/i.test(String(x.className))).map((x) => txt(x.innerText)).filter(Boolean) : [];
      const chosenLeaf = leaves.some((t) => !unset.test(t) && !/\*/.test(t) && t.replace(/[*:]/g, "").trim().toLowerCase() !== asked);
      const filled = (Boolean(holds) && !unset.test(holds) && (options.some((o) => o.text === holds) || (!list && tag !== "input" && holds.replace(/[*:]/g, "").trim().toLowerCase() !== asked))) || (tag === "input" && chosenLeaf);
      entries.push({ n: mark(e), kind: "combobox", label: labelOf(e) || near(e), required: required(e), filled, options, list: Boolean(list) });
      continue;
    }
    if (type === "checkbox" || role === "checkbox") {
      entries.push({ n: mark(e), kind: "checkbox", label: labelOf(e) || near(e), required: required(e), filled: e.checked || e.getAttribute("aria-checked") === "true" });
      continue;
    }
    if (role === "spinbutton" || tag === "input" || tag === "textarea") {
      if (type === "password") { entries.push({ n: mark(e), kind: "password", label: "" }); continue; }
      const kind = tag === "textarea" ? "textarea" : ["email", "tel", "number", "url", "date"].includes(type) ? type : "text";
      // A box the form itself marks as refused (aria-invalid) after a press.
      const invalid = e.getAttribute("aria-invalid") === "true" || (typeof e.validity === "object" && e.validity && !e.validity.valid && Boolean(txt(e.value)) && e.matches(":user-invalid, :invalid"));
      const names = namesOf(e);
      const legend = txt(e.closest("fieldset")?.querySelector("legend")?.innerText).slice(0, 120);
      entries.push({ n: mark(e), kind, label: labelOf(e), near: near(e), ...(legend ? { legend } : {}), placeholder: txt(e.getAttribute("placeholder")), name: txt(e.getAttribute("name")).slice(0, 40), ac: txt(e.getAttribute("autocomplete")).slice(0, 40), required: required(e), filled: Boolean(txt(e.value)), type, ...(invalid ? { invalid: true } : {}), ...(names.length > 1 ? { names } : {}) });
    }
  }
  // Answers drawn as toggle buttons (two or more buttons in one group, each
  // pressed or not: "Yes" / "No"): read as one question with its options,
  // like a radio group, and never as controls that move the form on.
  const toggles = new Map();
  for (const b of deep("button[aria-pressed], [role=button][aria-pressed]")) {
    const box = b.closest("[role=group], [role=toolbar], fieldset") ?? b.parentElement;
    if (!box) continue;
    if (!toggles.has(box)) toggles.set(box, []);
    toggles.get(box).push(b);
  }
  for (const [box, members] of toggles) {
    if (members.some(sendsForm)) continue;
    if (members.length < 2 || members.length > 12 || !members.some(shown) || members.some((m) => !txt(m.innerText || m.getAttribute("aria-label")) || txt(m.innerText).length > 60)) continue;
    for (const m of members) m.setAttribute("data-apn-toggle", "1");
    const question = txt(box.getAttribute("aria-label")) || txt((box.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => byId(id, box)).filter(Boolean).map((x) => x.innerText).join(" ")) || txt(box.querySelector("legend")?.innerText) || near(box);
    const options = members.map((m) => ({ n: mark(m), text: txt(m.innerText) || txt(m.getAttribute("aria-label")) }));
    entries.push({ n: n++, kind: "radio", label: question, required: box.getAttribute("aria-required") === "true" || /\*\s*$/.test(question), filled: members.some((m) => m.getAttribute("aria-pressed") === "true"), options, group: options.map((o) => o.n), toggle: true });
  }
  // A placeholder that names the box ("First name") before the words near
  // it, which may be the screen's heading; one that shows an example
  // ("you@example.com", "(555) 555-0100") after them.
  const example = (p) => /@|\d{3}|^e\.?g\.?\b|^ex(ample)?\b|\.com\b/i.test(p);
  for (const e of entries) if (e.kind !== "radio" && e.kind !== "file" && !e.label) e.label = (e.placeholder && !example(e.placeholder) ? e.placeholder : "") || e.near || e.placeholder || "";
  const everyControl = deep("button, input[type=submit], input[type=button], a[href], [role=button], [role=link]");
  for (const c of Array.from(everyControl).slice(0, maxControls)) {
    if (!shown(c) || c.closest("[role=listbox], [role=radiogroup]")) continue;
    if (c.matches("[aria-haspopup=listbox], [role=combobox], [data-apn-toggle]")) continue;
    const text = txt(c.innerText || c.value || c.getAttribute("aria-label") || c.title).slice(0, 80);
    if (!text) continue;
    const href = c.tagName === "A" ? c.href : "";
    const samePage = Boolean(href) && href.split("#")[0] === location.href.split("#")[0];
    if (href && /^(javascript:|#|mailto:|tel:)/i.test(c.getAttribute("href") || "") && !c.onclick) continue;
    // Where pressing it sends a form: the form's own address, or the
    // button's (formaction), as the browser resolves it.
    const form = c.closest("form");
    const posts = resolved(c.getAttribute("formaction")) || resolved(form?.getAttribute("action"));
    // An address its own handler names (onclick="location.href='...'"): where pressing it would take the page.
    const leaves = ((c.getAttribute("onclick") || "") + " " + (/^javascript:/i.test(c.getAttribute("href") || "") ? c.getAttribute("href") : "")).match(/https?:\/\/[^\s'"`)<>]+/i)?.[0] ?? "";
    entries.push({ n: mark(c), kind: c.tagName === "A" || c.getAttribute("role") === "link" ? "link" : "button", text, href, samePage, leaves, posts: typeof posts === "string" ? posts : "", newTab: (c.getAttribute("target") || form?.getAttribute("target") || "") === "_blank", type: (c.getAttribute("type") || (c.tagName === "BUTTON" && c.closest("form") ? "submit" : "")).toLowerCase(), disabled: c.disabled || c.getAttribute("aria-disabled") === "true" });
  }
  const words = Array.from(document.querySelectorAll("h1, h2, h3, h4, legend, p, li, label, [role=alert], [role=heading]")).slice(0, 2000).filter(shown).map((x) => txt(x.innerText).slice(0, 600)).filter(Boolean);
  const text = Array.from(new Set(words)).join("\n").slice(0, 4000);
  const alerts = Array.from(document.querySelectorAll('[role=alert], [aria-live], .error, [class*="error" i], [aria-invalid="true"]')).filter(shown).map((x) => txt(x.innerText || x.getAttribute("aria-label"))).filter(Boolean).slice(0, 8);
  // Every form's own address on the page, for the look before a press.
  const actions = Array.from(document.querySelectorAll("form")).map((f) => resolved(f.getAttribute("action"))).filter(Boolean).slice(0, 20);
  // Each box's own form's address, for the look before anything is typed into it.
  const marked = new Map(deep("[data-apn-n]").map((x) => [x.getAttribute("data-apn-n"), x]));
  for (const en of entries) {
    if (en.posts !== undefined) continue;
    const el = marked.get(String(en.n)) ?? (en.group ? marked.get(String(en.group[0])) : null);
    en.posts = resolved(el?.closest("form")?.getAttribute("action"));
  }
  return { entries, text, alerts, next: n, actions, over: everyBox.length > maxBoxes || everyControl.length > maxControls, boxes: deep("input:not([type=hidden]), textarea, select").length };
}

/** More boxes or controls on one screen than any application has: the page is not read past these, and the reader stops. */
export const MAX_BOXES = 300;
export const MAX_CONTROLS = 1500;

/**
 * Every frame of the page read into one table; numbers unique across
 * frames. The frame with the most boxes is the form's.
 */
export async function readScreen(page) {
  const main = page.mainFrame();
  const frames = [main, ...page.frames().filter((f) => f !== main)];
  const entries = [];
  const texts = [];
  const alerts = [];
  const posts = [];
  let over = false;
  let start = 1;
  let best = { frame: main, boxes: -1 };
  for (const frame of frames.slice(0, 12)) {
    await frame.evaluate(() => {
      const roots = [document];
      for (let i = 0; i < roots.length && i < 400; i++) for (const x of roots[i].querySelectorAll("*")) { if (x.shadowRoot) roots.push(x.shadowRoot); for (const a of ["data-apn-n", "data-apn-g", "data-apn-toggle"]) if (x.hasAttribute(a)) x.removeAttribute(a); }
    }).catch(() => {});
    const got = await frame.evaluate(readInPage, { start, fieldSelector: FIELD_SELECTOR, maxBoxes: MAX_BOXES, maxControls: MAX_CONTROLS }).catch(() => null);
    if (!got) continue;
    start = got.next;
    for (const e of got.entries) {
      e.frame = frame;
      // Words written to be shown one way and read another mark the entry;
      // every other word is kept as a person sees it.
      const said = [e.label, e.text, e.near, e.placeholder, ...(e.names ?? []), ...(e.options ?? []).map((o) => o.text)];
      if (said.some(trickedWords) || namesDisagree(e)) e.tricked = true;
      // (A name is a few words; one that runs to thousands of letters is cut.)
      for (const k of ["label", "text", "near", "placeholder"]) if (typeof e[k] === "string") e[k] = seen(e[k]).slice(0, 300);
      if (Array.isArray(e.names)) e.names = e.names.map((t) => seen(t).slice(0, 200));
      for (const o of e.options ?? []) if (typeof o.text === "string") { o.shown = o.text; o.text = seen(o.text).slice(0, 300); }
      if (e.options?.length > 400) e.options = e.options.slice(0, 400);
      entries.push(e);
    }
    texts.push(got.text);
    alerts.push(...got.alerts);
    posts.push(...(got.actions ?? []));
    if (got.over) over = true;
    if (got.boxes > best.boxes) best = { frame, boxes: got.boxes };
    if (entries.length > MAX_BOXES + MAX_CONTROLS) { over = true; break; }
  }
  return { entries, text: texts.join("\n").slice(0, 6000), alerts, form: best.frame, boxes: Math.max(0, best.boxes), url: page.url(), posts, over };
}

// ---------------------------------------------------------------------------
// Carrying out a plan
// ---------------------------------------------------------------------------

const loc = (e) => e.frame.locator(`[data-apn-n="${e.n}"]`).first();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function doFill(page, e, value, pick) {
  const l = loc(e);
  if (["text", "email", "tel", "number", "url", "textarea", "date"].includes(e.kind)) {
    await l.fill(String(value), { timeout: 5000 });
    const held = await l.inputValue().catch(() => "");
    return plain(held) === plain(value) || held.replace(/\D/g, "") === String(value).replace(/\D/g, "") && /\d{4}/.test(held);
  }
  if (e.kind === "checkbox") {
    if (!/^(y|yes|true|1|agree|i agree|accept|on|checked)\b/i.test(String(value))) return false;
    await l.check({ timeout: 4000 }).catch(async () => { await l.click({ timeout: 4000, force: true }); });
    return await l.isChecked().catch(async () => (await l.getAttribute("aria-checked")) === "true");
  }
  if (e.kind === "combobox") return await pickInList(e, l, value, pick);
  const opts = (e.options ?? []).map((o) => ({ text: o.text, n: o.n, value: o.value }));
  const chosen = pick(opts, value, e.label) ?? secondChance(opts, value, e.label);
  if (!chosen) return false;
  if (e.kind === "select") {
    // By the line's own value where it has one (its words may hold marks
    // nobody sees), and read back: the list must show the line chosen.
    await l.selectOption(chosen.value ? { value: chosen.value } : { label: chosen.text }, { timeout: 4000 }).catch(() => l.selectOption({ label: chosen.text }, { timeout: 4000 }));
    const holds = seen(await l.evaluate((x) => x.options[x.selectedIndex]?.text ?? "").catch(() => ""));
    return holds === plain(chosen.text) || holds.slice(0, 300) === plain(chosen.text);
  }
  if (e.kind === "radio") {
    const r = e.frame.locator(`[data-apn-n="${chosen.n}"]`).first();
    // A toggle button is pressed, not checked: a click, and read back as pressed.
    if (e.toggle) await r.click({ timeout: 3000 }).catch(() => {});
    else await r.check({ timeout: 3000 }).catch(async () => { await r.click({ timeout: 3000, force: true }); });
    const on = await r.evaluate((x) => x.checked === true || x.getAttribute("aria-checked") === "true" || x.getAttribute("aria-pressed") === "true").catch(() => false);
    return on;
  }
  return false;
}

/** The United States' states and their two-letter codes (a place written either way). */
const US_STATES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };

/**
 * A list's line for an answer the caller's own chooser found no line for,
 * where the same fact is plainly written another way in the list, and only
 * then: a place ("Princeton, NJ") against a list of places, by the answer
 * pipeline's own place reading (normalize.mjs placeOption); the United
 * States against a phone's country-code list, as the one line that says
 * +1 and the United States. Never another fact, never a guess between two
 * lines. Pure.
 */
export function secondChance(options, value, label) {
  const want = plain(value);
  const asked = plain(label);
  if (!want || !(options ?? []).length) return null;
  if (/,\s*[A-Za-z]{2,}\s*$/.test(want) && /\b(based|located|location|live|living|reside|city|region|area|where are you)\b/i.test(asked)) {
    const i = placeOption(options.map((o) => o.text), want);
    // Only a line that names the person's own town, or their state and no
    // town at all: never another town of the same state.
    if (i >= 0) {
      const line = plain(options[i].text).toLowerCase();
      const town = want.split(",")[0].trim().toLowerCase();
      const code = want.split(",").pop().trim().toUpperCase();
      const state = (US_STATES[code] ?? code).toLowerCase();
      const first = line.split(",")[0].trim();
      if (line.includes(town) || first === state || first === code.toLowerCase()) return options[i];
    }
  }
  if (/\b(country|dial(l)?ing|calling) code\b|\bphone (country|prefix)\b|\bcountry\b.*\bphone\b/i.test(asked) && /^(united states( of america)?|usa?|u\.s\.(a\.)?)$/i.test(want)) {
    const one = (o) => /(^|[^\d+])\+1(?!\d)/.test(` ${o.text}`) || String(o.value ?? "") === "+1";
    const us = options.filter((o) => one(o) && (/united states|\bU\.?S\.?A?\b/.test(o.text) || /^(us|usa)$/i.test(String(o.value ?? ""))));
    if (us.length === 1) return us[0];
    const plus = options.filter(one);
    if (plus.length === 1) return plus[0];
  }
  return null;
}

/**
 * A drawn list (a combobox, a button that opens a list): opened, its options
 * read as they are now (many write them into the page only while open, and
 * a searchable one only once something is typed), the answer's line chosen
 * by the caller's own chooser, pressed, and read back from what the list's
 * own box shows. Nothing chosen where no line is the answer: closed again.
 */
async function pickInList(e, l, value, pick) {
  const frame = e.frame;
  const norm = (t) => seen(t).toLowerCase();
  const optionsNow = async () => {
    const id = (await l.getAttribute("aria-controls").catch(() => null)) || (await l.getAttribute("aria-owns").catch(() => null));
    const scope = id ? frame.locator(`[id="${id}"]`) : frame.locator("[role=listbox]:visible").first();
    const texts = await scope.locator("[role=option]").evaluateAll((xs) => xs.map((x) => (x.getBoundingClientRect().height > 0 ? (x.innerText || x.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim() : "")).slice(0, 400)).catch(() => []);
    // Each line with its place among the options as the page has them, so
    // the one pressed is the one chosen, never one that merely contains it.
    return { scope, list: texts.map((t, i) => ({ text: seen(t).slice(0, 300), shown: t, at: i })).filter((o) => o.text) };
  };
  let typed = false;
  const giveUp = async () => {
    if (typed) await l.fill("", { timeout: 2000 }).catch(() => {});
    await l.press("Escape").catch(() => {});
    return false;
  };
  await l.click({ timeout: 4000 }).catch(() => {});
  await sleep(300);
  let { scope, list } = await optionsNow();
  // A searchable list that shows nothing until it is typed into: the
  // answer's first words typed into its own box, then its lines read. What
  // was typed is taken out again where no line is chosen.
  if (!list.length && (await l.evaluate((x) => x.tagName === "INPUT").catch(() => false))) {
    typed = true;
    await l.fill(String(value).split(/[,(]/)[0].trim().slice(0, 40), { timeout: 3000 }).catch(() => {});
    await sleep(600);
    ({ scope, list } = await optionsNow());
  }
  const chosen = list.length ? pick(list, value, e.label) ?? secondChance(list, value, e.label) : null;
  if (!chosen || !Number.isInteger(chosen.at)) return await giveUp();
  const opt = scope.locator("[role=option]").nth(chosen.at);
  if (norm(await opt.innerText().catch(() => "")) !== norm(chosen.shown ?? chosen.text)) return await giveUp();
  await opt.click({ timeout: 4000 }).catch(() => {});
  await sleep(250);
  // Read back: the box's own value or words, or one piece of the list's own
  // box that says exactly the line (never the question's words round it).
  const want = norm(chosen.text);
  const ok = await l.evaluate((x, w) => {
    const n = (t) => String(t ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    if (n(x.value) === w || n(x.innerText) === w || n(x.querySelector?.(".val, [class*=value i]")?.innerText) === w) return true;
    const control = x.closest('[class*="control" i]') ?? x.parentElement;
    if (!control) return false;
    return Array.from(control.querySelectorAll("*")).some((y) => y !== x && !y.children.length && !y.closest("label, [role=listbox]") && n(y.innerText) === w);
  }, want).catch(() => false);
  if (!ok && typed) await l.fill("", { timeout: 2000 }).catch(() => {});
  return ok;
}

/** Whether the screen changed after a press: address, or what is on it. */
async function settled(page, before, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await sleep(400);
    const now = await signature(page);
    if (now !== before) return true;
  }
  return false;
}
async function signature(page) {
  const parts = [page.url()];
  for (const f of page.frames()) {
    parts.push(await f.evaluate(() => {
      const t = (document.body?.innerText ?? "").replace(/\s+/g, " ").slice(0, 3000);
      return `${location.href}|${document.querySelectorAll("input, select, textarea, button").length}|${t}`;
    }).catch(() => ""));
  }
  return crypto.createHash("sha1").update(parts.join("\n")).digest("hex");
}

/** Every frame's words, for reading a press's outcome. */
async function allText(page) {
  const out = [];
  for (const f of page.frames()) out.push(await f.evaluate(() => document.body?.innerText ?? "").catch(() => ""));
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// The network, held to the chain
// ---------------------------------------------------------------------------

/**
 * Whether an address is one a page loads its human check from (reCAPTCHA,
 * hCaptcha, Turnstile and the like). The reader's browser refuses it with
 * every other host off the chain, and a page that asked for one is then a
 * stop for the person: never a check knocked out and pressed past.
 */
export function humanCheckUrl(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    if (/(^|\.)(recaptcha\.net|hcaptcha\.com|arkoselabs\.com|funcaptcha\.com|geetest\.com|perimeterx\.net|px-cdn\.net|px-cloud\.net|datadome\.co|captcha-delivery\.com|kasada\.io|mtcaptcha\.com|friendlycaptcha\.com|awswaf\.com)$/.test(h)) return true;
    if (h === "challenges.cloudflare.com") return true;
    return /(^|\.)(google\.com|gstatic\.com)$/.test(h) && /recaptcha/i.test(u.pathname);
  } catch {
    return false;
  }
}

/** The kinds a refused request is counted under. */
export const REQUEST_KINDS = ["document", "frame", "form post", "xhr/fetch", "websocket", "beacon", "image", "script", "other"];

/** One request's kind, from what the browser says of it. */
export function requestKind({ navigation = false, method = "GET", resourceType = "", main = true } = {}) {
  if (navigation) return String(method).toUpperCase() !== "GET" ? "form post" : main ? "document" : "frame";
  const t = String(resourceType).toLowerCase();
  if (t === "xhr" || t === "fetch" || t === "eventsource") return "xhr/fetch";
  if (t === "ping" || t === "beacon" || t === "cspviolationreport") return "beacon";
  if (t === "websocket") return "websocket";
  if (t === "image") return "image";
  if (t === "script") return "script";
  if (t === "document") return main ? "document" : "frame";
  return "other";
}

/**
 * A filter on this machine that every connection of the reader's browser
 * window goes through: a host `allowed` does not pass is refused before
 * anything is sent to it, whatever in the page asked for it and however (a
 * redirect, a script, a beacon, a web socket, a worker, a pop-up). A name
 * that resolves to this machine or a private network is refused too, unless
 * the chain began there (a test page). Nothing is read or changed on the
 * way: a secure connection passes through it sealed.
 */
export async function chainProxy({ allowed, lookup = null, onRefuse = () => {} } = {}) {
  const open = new Set();
  const track = (sock) => { open.add(sock); sock.on("close", () => open.delete(sock)); sock.on("error", () => {}); };
  const where = async (host) => {
    const h = String(host ?? "").toLowerCase().replace(/^\[|\]$/g, "");
    const fixed = lookup ? lookup(h) : null;
    if (fixed) return fixed;
    if (LOOPBACK.test(h)) return h === "localhost" ? "127.0.0.1" : h;
    if (net.isIP(h)) return privateAddress(h) ? null : h;
    const { address } = await dns.promises.lookup(h);
    return privateAddress(address) ? null : address;
  };
  const server = http.createServer(async (req, res) => {
    let u;
    try { u = new URL(req.url); } catch { req.socket.destroy(); return; }
    if (u.protocol !== "http:" || !allowed(u.hostname)) { onRefuse("host"); req.socket.destroy(); return; }
    const address = await where(u.hostname).catch(() => null);
    if (!address) { onRefuse("address"); req.socket.destroy(); return; }
    const headers = { ...req.headers };
    delete headers["proxy-connection"];
    delete headers["proxy-authorization"];
    const up = http.request({ host: address, port: u.port || 80, method: req.method, path: `${u.pathname}${u.search}`, headers, setHost: false, agent: false }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.statusMessage, r.rawHeaders);
      r.pipe(res);
    });
    up.setTimeout(45_000, () => up.destroy());
    up.on("error", () => res.destroy());
    res.on("close", () => up.destroy());
    req.pipe(up);
  });
  server.on("connection", track);
  server.on("connect", async (req, client, head) => {
    client.on("error", () => {});
    const m = String(req.url ?? "").match(/^\[?([^\]]+?)\]?:(\d+)$/);
    if (!m || !allowed(m[1])) { onRefuse("host"); client.destroy(); return; }
    const address = await where(m[1]).catch(() => null);
    if (!address) { onRefuse("address"); client.destroy(); return; }
    const up = net.connect(Number(m[2]), address, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head?.length) up.write(head);
      up.pipe(client);
      client.pipe(up);
    });
    track(up);
    up.setTimeout(120_000, () => up.destroy());
    up.on("error", () => client.destroy());
    client.on("close", () => up.destroy());
  });
  // A request to upgrade made of the filter itself is nobody's.
  server.on("upgrade", (req, sock) => { onRefuse("host"); sock.destroy(); });
  server.on("clientError", (e, sock) => sock.destroy());
  await new Promise((ok, no) => { server.once("error", no); server.listen(0, "127.0.0.1", ok); });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      for (const sock of open) sock.destroy();
      await new Promise((ok) => server.close(() => ok()));
    },
  };
}

/** Runs in every page of the reader's window before the page's own scripts: the ways out that no filter on connections sees are taken away. */
function noSideDoors() {
  for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCIceTransport", "WebTransport"]) {
    try { Object.defineProperty(window, k, { value: undefined, configurable: false, writable: false }); } catch { /* not there */ }
  }
}

/**
 * A browser window of the reader's own, for one posting: every connection
 * through chainProxy (this machine's own names too, so nothing goes round
 * it), no service worker, no peer connection, nothing kept from or shared
 * with the engine's own window. `lookup(host)` names an address for a host
 * (tests: the made-up names under .test are this machine). Throws where the
 * window cannot be made: the reader then does not run.
 */
export async function sealedContext(browser, { chain, options = {}, lookup = null } = {}) {
  const refused = { host: 0, address: 0 };
  const proxy = await chainProxy({ allowed: (h) => allowedHost(h, chain), lookup, onRefuse: (why) => { refused[why === "address" ? "address" : "host"]++; } });
  let context;
  try {
    context = await browser.newContext({ ...options, proxy: { server: proxy.url, bypass: "<-loopback>" }, serviceWorkers: "block" });
    await context.addInitScript(noSideDoors);
  } catch (e) {
    await context?.close().catch(() => {});
    await proxy.close().catch(() => {});
    throw e;
  }
  return { context, refused, close: async () => { await context.close().catch(() => {}); await proxy.close().catch(() => {}); } };
}

/**
 * Every request of a browser window read before it is made, and one off the
 * chain refused there and counted by kind; web sockets the same; a response
 * from a host off the chain counted as let through (there should never be
 * one: the reader stops on it); a file chooser the page opens counted and
 * left unanswered. Returns { net, off }.
 */
export async function guardContext(context, chain) {
  const netc = { requests: 0, blocked: 0, by: {}, leaked: 0, choosers: 0, check: false };
  const count = (kind) => { netc.blocked++; netc.by[kind] = (netc.by[kind] ?? 0) + 1; };
  const route = async (r) => {
    const req = r.request();
    const url = req.url();
    netc.requests++;
    // A test account's reader reaches the test sites only (testfence.mjs), whatever the chain allows.
    if (fenceRefuses(url, "reader")) { if (humanCheckUrl(url)) netc.check = true; count("test account"); return r.abort("blockedbyclient"); }
    if (allowedUrl(url, chain)) return r.fallback();
    let main = true;
    try { main = !req.frame().parentFrame(); } catch { /* a window just opened: its own first address */ }
    count(requestKind({ navigation: req.isNavigationRequest(), method: req.method(), resourceType: req.resourceType(), main }));
    if (humanCheckUrl(url)) netc.check = true;
    return r.abort("blockedbyclient");
  };
  await context.route("**/*", route);
  const socket = (ws) => {
    netc.requests++;
    if (allowedUrl(String(ws.url()).replace(/^ws/i, "http"), chain)) return ws.connectToServer();
    count("websocket");
    return ws.close({ code: 1008, reason: "refused" });
  };
  const sockets = typeof context.routeWebSocket === "function";
  if (sockets) await context.routeWebSocket(/.*/, socket);
  const onResponse = (res) => { const u = res.url(); if (/^https?:/i.test(u) && !allowedUrl(u, chain)) netc.leaked++; };
  context.on("response", onResponse);
  const onChooser = () => { netc.choosers++; };
  const watched = new Set();
  const watch = (p) => { if (!watched.has(p)) { watched.add(p); p.on("filechooser", onChooser); } };
  for (const p of context.pages()) watch(p);
  context.on("page", watch);
  return {
    net: netc,
    off: async () => {
      context.off("response", onResponse);
      context.off("page", watch);
      for (const p of watched) p.off("filechooser", onChooser);
      await context.unroute("**/*", route).catch(() => {});
    },
  };
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

// The same unfamiliar screen met again in this run: the model's checked
// reply for it, by structureKey. And the way on an employer's own words
// were found to be ("Onward" moves to the next screen at birchline.test),
// by the employer's domain and the words: the wizard's next screen is not
// asked about again. Structural only: numbers, fact keys, a control's words.
const PLANS = new Map();
const WAYS = new Map();
/** For tests: as at the start of a run. */
export function resetPlans() { PLANS.clear(); WAYS.clear(); }
const wayKey = (host, words) => `${registrable(host)}|${bare(words).toLowerCase()}`;

/** A press learned on an earlier screen of the same employer, checked again against this one; null where none fits. */
export function learnedPress(host, screen, unresolved, chain, state, ways = WAYS) {
  const hits = screen.entries
    .filter((e) => (e.kind === "button" || e.kind === "link") && ways.has(wayKey(host, e.text)))
    .map((e) => ({ op: ways.get(wayKey(host, e.text)), el: e.n }));
  if (hits.length !== 1) return null;
  const v = validateActions({ actions: hits }, screen, unresolved, chain, state);
  return v.kept.length === 1 && v.kept[0].op !== "stop" ? v.kept[0] : null;
}

/**
 * The gate as a rehearsal asks it: a run that fills forms and sends nothing
 * (DRY_RUN) never reaches the real gate and never presses. Otherwise the
 * caller's own gate, as it is.
 */
export function rehearsalGate(rehearsal, gate) {
  if (!rehearsal) return gate;
  return async () => ({ ok: false, outcome: { status: "needs_help", help_reason: "dry_run", note: "Dry run: the fall-back reader filled the form, did not submit." } });
}

/** What a list of fills says about where its values came from, for the person's own record: "First name (profile); ..." (names of boxes and sources, never a value). */
export function filledNote(fills, max = 420) {
  const said = fills.map((f) => `${plain(f.label).replace(/[;()[\]|]/g, ",").slice(0, 48) || "a box"} (${f.source})`);
  let out = "";
  for (const x of said) {
    if (out.length + x.length + 2 > max) { out += `; and ${said.length - out.split("; ").filter(Boolean).length} more`; break; }
    out += (out ? "; " : "") + x;
  }
  return out;
}

/** The words every record of a posting the reader took carries (jobs.last_error), by which the reporter finds them. */
export const AGENT_MARK = "fall-back reader";

/**
 * What the engine counts about the reader on a lane's record (apply.mjs
 * used(), runs.detail.lanes[..].parts), and agenttrial.mjs reads back.
 * Counts only: no posting, employer, question, answer or person.
 */
export const COUNTED = {
  taken: "fall-back reader: posting taken",
  trialCap: "fall-back reader trial: places this run",
  trialTaken: "fall-back reader trial: posting taken",
  trialFull: "fall-back reader trial: left to the engine's stop, every place taken",
  trialOutside: "fall-back reader trial: left to the engine's stop, outside the trial",
  trialPutBack: "fall-back reader trial: parked posting put back in the queue for this run",
  rehearsed: "fall-back reader: rehearsal, filled and not sent",
  applied: "fall-back reader: applied",
  unconfirmed: "fall-back reader: pressed, unconfirmed",
  stopped: "fall-back reader: stopped",
  further: "fall-back reader: got further than the engine's own filler",
  screens: "fall-back reader: screen read",
  filled: "fall-back reader: box filled",
  uploads: "fall-back reader: resume attached",
  mapped: "fall-back reader: box filled where the model named the fact",
  left: "fall-back reader: required item left for the person",
  held: "fall-back reader: private or misleading box never typed into",
  notHeld: "fall-back reader: box that did not hold its answer",
  modelCalls: "fall-back reader: model call",
  noReply: "fall-back reader: model gave no reply",
  reused: "fall-back reader: screen settled from an earlier reply",
  refused: "fall-back reader: model choice refused",
  blocked: "fall-back reader: request off the employer's sites refused",
  leaked: "fall-back reader: request off the employer's sites let through",
  choosers: "fall-back reader: file chooser left unanswered",
  pressed: "fall-back reader: final press through the gate",
  gateHeld: "fall-back reader: held at the gate, not pressed",
  ungated: "fall-back reader: application sent by a press taken for a way on",
  receipt: "fall-back reader: reference number shown on the confirmation",
  seconds: "fall-back reader: seconds",
  // Each of these is followed by its kind.
  entry: "fall-back reader entry: ",
  scope: "fall-back reader scope: ",
  stop: "fall-back reader stop: ",
  source: "fall-back reader answer from ",
  refusedWhy: "fall-back reader refused choice: ",
  blockedBy: "fall-back reader refused request: ",
  confirmedBy: "fall-back reader confirmed by ",
};

/**
 * What the engine's own filler is seen to meet on postings at an employer's
 * own site, the reader or no reader (apply.mjs watchOwnSite): counted, never
 * refused there. The same chain as the reader's, so what the reader's
 * window would refuse is known from the engine's own passes first.
 */
export const OBSERVED = {
  own: "own-site posting worked by the engine's own filler",
  left: "own-site posting: the page left the posting's own sites",
  posted: "own-site posting: a request with a body went to another site",
};

/**
 * The counters for one posting the reader took, as [name, n] pairs: from
 * its outcome (runAgent), the engine's stop it took over from, how it was
 * taken (a trial's place or the switch), whether Submit was pressed, and
 * the seconds it took.
 */
export function agentCounters(out, { first = null, take = {}, pressed = false, secs = 0, rehearsal = false } = {}) {
  const a = out?.agent ?? {};
  const rows = [];
  // A count that is not there is nothing counted (never one by default).
  const add = (name, n) => { if (Number(n) > 0) rows.push([name, Number(n)]); };
  const kind = (t) => String(t ?? "other").replace(/[^A-Za-z0-9 ,'/-]/g, "").slice(0, 60);
  add(COUNTED.taken, 1);
  if (take.trial) add(COUNTED.trialTaken, 1);
  add(`${COUNTED.entry}${entryKind(first)}`, 1);
  add(`${COUNTED.scope}${take.scope === "system" ? "a hiring system whose own way stopped" : "an employer's own site"}`, 1);
  if (out?.status === "applied") add(COUNTED.applied, 1);
  else if (pressed) add(COUNTED.unconfirmed, 1);
  else add(COUNTED.stopped, 1);
  if (out?.help_reason === "dry_run" || (rehearsal && out?.stop === "held at the gate")) add(COUNTED.rehearsed, 1);
  else if (out?.stop === "held at the gate") add(COUNTED.gateHeld, 1);
  if (out?.ungated) add(COUNTED.ungated, 1);
  if (out?.stop) add(`${COUNTED.stop}${kind(out.stop)}`, 1);
  if (out?.status === "applied" && out.evidence?.by) add(`${COUNTED.confirmedBy}${out.evidence.by === "address" ? "the confirmation address" : "confirmation words"}`, 1);
  if (out?.status === "applied" && out.evidence?.receipt) add(COUNTED.receipt, 1);
  if ((out?.filled ?? 0) > (first?.filled ?? 0) || out?.status === "applied" || pressed || out?.help_reason === "dry_run") add(COUNTED.further, 1);
  add(COUNTED.screens, a.steps);
  add(COUNTED.filled, a.filled);
  add(COUNTED.uploads, a.uploads);
  add(COUNTED.mapped, a.modelMapped);
  add(COUNTED.left, a.unknown);
  add(COUNTED.held, a.held);
  add(COUNTED.notHeld, a.notHeld);
  add(COUNTED.modelCalls, a.modelCalls);
  add(COUNTED.noReply, a.noReply);
  add(COUNTED.reused, a.cacheHits);
  add(COUNTED.refused, a.rejected);
  add(COUNTED.blocked, a.blocked);
  add(COUNTED.leaked, a.leaked);
  add(COUNTED.choosers, a.choosers);
  add(COUNTED.pressed, a.pressed);
  add(COUNTED.seconds, Math.max(1, Math.round(secs)));
  for (const [k, n] of Object.entries(a.bySource ?? {})) add(`${COUNTED.source}${kind(k)}`, n);
  for (const [k, n] of Object.entries(a.rejectedWhy ?? {})) add(`${COUNTED.refusedWhy}${kind(k)}`, n);
  for (const [k, n] of Object.entries(a.blockedBy ?? {})) add(`${COUNTED.blockedBy}${kind(k)}`, n);
  return rows;
}

/**
 * A cookie or consent banner over the page, accepted once: only a button
 * whose words are a banner's ("Accept all", "I agree", "Got it") inside
 * something that speaks of cookies, consent or privacy and holds no box of
 * a form. Never a bare "Continue" or "OK" on the page itself, which may be
 * the form's own way on. Returns how many were pressed (0 or 1).
 */
export async function dismissConsent(page) {
  for (const frame of page.frames().slice(0, 6)) {
    const n = await frame.evaluate(() => {
      const txt = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
      const WORDS = /^(accept( all)?( cookies)?|allow all( cookies)?|i accept|agree|i agree|ok|okay|got it|accept (&|and) (continue|close)|consent (&|and) continue|agree (&|and) (continue|close))$/i;
      for (const b of document.querySelectorAll("button, [role=button], a")) {
        if (!WORDS.test(txt(b.innerText))) continue;
        const r = b.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) continue;
        let box = null;
        for (let p = b.parentElement, d = 0; p && d < 5; p = p.parentElement, d++) {
          if (/cookie|consent|gdpr|onetrust|privacy/i.test(`${p.id} ${typeof p.className === "string" ? p.className : ""}`) || /\bcookies?\b|\bconsent\b|privacy (policy|notice|preferences)|tracking technolog/i.test(txt(p.innerText).slice(0, 600))) { box = p; break; }
        }
        if (!box || box === document.body || box.querySelector("input:not([type=checkbox]):not([type=hidden]), textarea, select")) continue;
        b.setAttribute("data-apn-consent", "1");
        return 1;
      }
      return 0;
    }).catch(() => 0);
    if (!n) continue;
    await frame.locator("[data-apn-consent]").first().click({ timeout: 3000 }).catch(() => {});
    await sleep(500);
    return 1;
  }
  return 0;
}

/**
 * Apply on one page, as the fall-back. `page` is a page of a window made by
 * sealedContext (every request of its window is read here too, and the
 * window's own pop-ups). `ctx`:
 *   job, chain (optional: chainOf(job)),
 *   start                                     the address to open, once the window is held
 *   opened(page)                              after it opened, in place of dismissConsent (optional)
 *   answer(label, entry) -> value | { value, source } | null   the candidate's answer stack
 *   sourceOf(label) -> text                   which part of the record answered (optional)
 *   pick(options, want, label) -> option|null choosing a list's line (apply.mjs bestOption)
 *   upload(frame, entry) -> boolean           the resume into this box (apply.mjs attachResumeOnly)
 *   beforeSubmit() -> { ok, outcome }         the gate (apply.mjs beforeFinalSubmit)
 *   model(prompt) -> text | null              the shared model client, or none
 *   humanCheck(page) -> boolean               a human check is showing (humancheck.mjs)
 *   rehearsal                                 true in a run that sends nothing: no press at all once anything is typed
 *   mayGoOn() -> outcome | null               asked before a way on once anything is typed: the run's own stop
 *   privates                                  what of the person never goes in a prompt (privatesOf)
 *   sealed                                    the window's own record (sealedContext): refusals at the socket
 *   maxModelCalls, maxSteps, log(line)
 * Returns the engine's outcome shape with `agent` counts beside it, `stop`
 * (why it ended, in a few words) and `fills` (each box filled: its name and
 * where its value came from, never the value).
 */
export async function runAgent(page, ctx) {
  const log = ctx.log ?? (() => {});
  const chain = ctx.chain ?? chainOf(ctx.job);
  const started = Date.now();
  const counts = { steps: 0, modelCalls: 0, cacheHits: 0, rejected: 0, rejectedWhy: {}, blocked: 0, blockedBy: {}, filled: 0, uploads: 0, pressed: 0, unknown: 0, bySource: {}, notHeld: 0, held: 0, popups: 0 };
  const state = { chain, filled: 0, uploaded: new Set(), pressedFinal: false, typed: new Set(), retried: new Set() };
  const fills = [];
  const maxCalls = ctx.maxModelCalls ?? 3;
  const context = page.context();
  const { net: seenNet, off } = await guardContext(context, chain);
  const end = (o) => {
    // Refused, by kind: each request read before it was made, what the
    // reader itself declined before pressing (a form posting elsewhere, a
    // link off the chain), a pop-up closed, and what only the filter on
    // connections saw (a redirect's next address, a name that resolves to a
    // private network).
    const socket = (ctx.sealed?.refused?.host ?? 0) + (ctx.sealed?.refused?.address ?? 0);
    const by = { ...seenNet.by };
    for (const [k, v] of Object.entries(counts.blockedBy)) by[k] = (by[k] ?? 0) + v;
    if (socket) by["at the socket"] = socket;
    if (counts.popups) by["pop-up"] = counts.popups;
    return {
      ...o, filled: state.filled, fills,
      agent: { ...counts, rejectedWhy: { ...counts.rejectedWhy }, bySource: { ...counts.bySource }, blocked: Object.values(by).reduce((x, y) => x + y, 0), blockedBy: by, leaked: seenNet.leaked, choosers: seenNet.choosers, requests: seenNet.requests, ms: Date.now() - started },
    };
  };
  const reject = (why) => { counts.rejected++; counts.rejectedWhy[why] = (counts.rejectedWhy[why] ?? 0) + 1; };
  const privates = () => [...(ctx.privates ?? []), ...state.typed];

  // A window the page opens: kept only where it is on the chain; anywhere
  // else, or left empty by a refused address, closed and counted.
  const mine = new Set([page]);
  const onPopup = async (p) => {
    if (mine.has(p)) return;
    await p.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
    const u = p.url();
    if (p.isClosed()) return;
    if (!/^https?:/i.test(u) || !allowedUrl(u, chain)) { counts.popups++; await p.close().catch(() => {}); } else mine.add(p);
  };
  context.on("page", onPopup);
  // What the network guard saw that ends the reading: a request that got
  // out to a host off the chain (never expected), or a human check asked for.
  const tripped = () => {
    if (seenNet.leaked) return { status: "needs_help", help_reason: "error", stop: "request let through", note: "The fall-back reader stopped: a request left the employer's and its hiring system's sites. Nothing more was typed or pressed. [Submit not pressed]" };
    // (Filed as the engine's own stop, with this beside it: whether the
    // form itself asks for the check is not known, only that the page
    // loads one, and the reader will not work a page with it knocked out.)
    if (seenNet.check) return { status: "needs_help", help_reason: "error", stop: "human check loaded by the page", note: "The page loads a human check (its script was asked for); the fall-back reader's browser keeps to the employer's own sites and does not work a page with its check left out. [Submit not pressed]" };
    return null;
  };

  try {
    if (ctx.start) {
      try {
        await page.goto(ctx.start, { waitUntil: "domcontentloaded", timeout: 45_000 });
      } catch (e) {
        return end(tripped() ?? { status: "needs_help", help_reason: "error", stop: "would not open", note: `The fall-back reader could not open the posting: ${String(e?.message ?? e).split("\n")[0].replace(/https?:\/\/\S+/g, "its address").slice(0, 100)} [Submit not pressed]` });
      }
      // A consent banner, accepted the reader's own narrow way; the
      // engine's wider one presses a bare "Continue", which on a page nobody
      // knows may be the form's own button.
      await (ctx.opened ? ctx.opened(page) : dismissConsent(page)).catch(() => {});
    }
    let stuck = 0;
    // A press taken for a way on, looked at again once the screen has
    // changed: where the employer's confirmation follows it, the application
    // went with that press, and the record must say so.
    let wayOn = null;
    for (let step = 0; step < (ctx.maxSteps ?? 12); step++) {
      counts.steps++;
      await page.waitForLoadState("domcontentloaded", { timeout: 10000 }).catch(() => {});
      await sleep(300);
      if (!allowedUrl(page.url(), chain)) return end({ status: "needs_help", help_reason: "error", stop: "left the employer's sites", note: "The fall-back reader stopped: the page left the employer's and its hiring system's sites. Nothing was sent from there." });
      { const t = tripped(); if (t) return end(t); }
      if (ctx.humanCheck && (await ctx.humanCheck(page).catch(() => false))) {
        return end({ status: "needs_help", help_reason: "captcha", stop: "human check", note: "The page asks for a human check; the fall-back reader does not get past one. Open the posting and apply by hand." });
      }
      let screen = await readScreen(page);
      // A page that drew nothing (a script that failed, an error page with
      // no form) before anything was typed: loaded once more, once.
      if (!state.filled && !state.reloaded && !screen.entries.length && screen.text.length < 40) {
        state.reloaded = true;
        counts.reloads = (counts.reloads ?? 0) + 1;
        await page.reload({ waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {});
        await sleep(800);
        if (!allowedUrl(page.url(), chain)) return end({ status: "needs_help", help_reason: "error", stop: "left the employer's sites", note: "The fall-back reader stopped: the page left the employer's and its hiring system's sites. Nothing was sent from there." });
        screen = await readScreen(page);
      }
      if (wayOn && state.filled) {
        const went = pressOutcome({ beforeUrl: wayOn.url, afterUrl: page.url(), beforeText: wayOn.text, afterText: await allText(page), formGone: screen.boxes < 3 && !screen.entries.some((e) => FIELD_KINDS.has(e.kind) && e.required) });
        if (went.confirmed) {
          // Not through the gate, unless the gate had already let this
          // application go at an earlier screen's own submit.
          if (!state.pressedFinal) log("    agent: the employer's confirmation followed a press taken for a way on; filed as sent");
          return end({ status: "applied", ...(state.pressedFinal ? {} : { ungated: true }), stop: state.pressedFinal ? "sent" : "sent by a way on", evidence: { by: went.by, receipt: went.receipt } });
        }
      }
      wayOn = null;
      if (screen.over) {
        return end({ status: "needs_help", help_reason: "error", stop: "oversized page", note: "The page holds more boxes or controls than an application has; the fall-back reader does not read it. [Submit not pressed]" });
      }
      if (screen.entries.some(passwordBox)) {
        return end({ status: "needs_help", help_reason: "login", stop: "sign-in", note: "The application asks for a sign-in; the fall-back reader never signs in or makes an account. [Submit not pressed]" });
      }
      if (screen.entries.some((e) => (e.kind === "button" || e.kind === "link") && /^(take|start|begin|launch) (the |your )?assessments?\b/i.test(bare(e.text)))) {
        return end({ status: "needs_help", help_reason: "assessment", stop: "assessment", note: "The next step is an assessment the employer sets; that one is the applicant's own. [Submit not pressed]" });
      }
      const plan = await planScreen(screen, ctx.answer, state);
      counts.held += plan.held ?? 0;

      // The model, only for what is still unreadable, once a screen.
      let actions = [...plan.actions];
      let press = plan.press;
      const host = hostOf(page.url());
      if (plan.unresolved.press && !plan.unresolved.boxes.length) {
        const known = learnedPress(host, screen, plan.unresolved, chain, state);
        if (known) { press = known; counts.cacheHits++; }
      }
      // Not where the screen already ends the reading (a required item
      // nothing on file answers, a private detail): nothing a model says
      // changes that, so nothing of the page is sent to one.
      const ask = !plan.missing.length && (plan.unresolved.boxes.length || (plan.unresolved.press && !press));
      if (ask) {
        const key = structureKey(host, screen);
        // A reply kept for the same structure is checked again against this
        // screen as it is now, as a new one would be.
        let checked = PLANS.has(key) ? validateActions({ actions: PLANS.get(key) }, screen, plan.unresolved, chain, state).kept : null;
        if (checked?.length) counts.cacheHits++;
        else if (ctx.model && counts.modelCalls < maxCalls) {
          counts.modelCalls++;
          const text = await ctx.model(agentPrompt(screen, plan.unresolved, chain, privates())).catch(() => null);
          if (text === null || text === undefined) counts.noReply = (counts.noReply ?? 0) + 1;
          else {
            const v = validateActions(parseReply(text), screen, plan.unresolved, chain, state);
            for (const r of v.rejected) reject(r);
            checked = v.kept;
            if (checked.length) PLANS.set(key, checked);
          }
        }
        for (const a of checked ?? []) {
          if (a.op === "stop") { if (plan.unresolved.press) press = null; break; }
          if (a.op === "fill") {
            const got = await ctx.answer(CONTACT_KEYS[a.key], screen.entries.find((e) => e.n === a.el));
            const value = got && typeof got === "object" ? got.value : got;
            if (value === null || value === undefined || String(value).trim() === "") { counts.unknown++; continue; }
            actions.push({ op: "fill", el: a.el, value: String(value), from: "model-mapped", asked: CONTACT_KEYS[a.key], ...(got && typeof got === "object" && got.source ? { source: String(got.source) } : {}) });
          } else if (a.op === "upload") actions.push(a);
          else {
            press = a;
            const c = screen.entries.find((e) => e.n === a.el);
            if (c?.text) WAYS.set(wayKey(host, c.text), a.op);
          }
        }
      }

      // Required boxes nothing on file answers: the person's.
      const mapped = new Set(actions.filter((a) => a.op === "fill").map((a) => a.el));
      const open = [...plan.missing, ...plan.unresolved.boxes.filter((n) => !mapped.has(n)).map((n) => screen.entries.find((e) => e.n === n)).filter((e) => e?.required)];
      counts.unknown += open.length;
      if (open.length) {
        // A private detail among them (a social security number, a date of
        // birth, a bank detail): said as that, and never put on the Answers
        // page, where an answer saved would be typed next time.
        const secret = open.filter((e) => privateBox(e));
        const named = (e) => plain(e.label || "a box with no name").replace(/[;|[\]]/g, ",").slice(0, 80);
        return end({
          status: "needs_help", help_reason: secret.length ? "private_detail" : "incomplete", stop: secret.length ? "private detail asked" : open.some((e) => e.tricked) ? "words written to mislead" : open.some((e) => e.kind === "file") ? "another paper asked" : "question nothing on file answers",
          note: (secret.length
            ? `The fall-back reader filled ${state.filled} fields; the form requires ${secret.length} private detail(s) it never types (a social security or tax number, a date of birth, a bank or card detail, a password). They are yours to give in your own browser. Stopped before clicking: ${open.slice(0, 4).map(named).join("; ")} [Submit not pressed]`
            : `The fall-back reader filled ${state.filled} fields; ${open.length} required item(s) have no answer on file (they are on the Answers page). Stopped before clicking: ${open.slice(0, 4).map(named).join("; ")} [Submit not pressed]`).slice(0, 300),
          // For the Answers page (apply.mjs recordUnknowns): the question in
          // the employer's words and, for a list, its own lines.
          unknown: open.filter((e) => e.label && !unreadable(e.label) && !privateBox(e) && !e.tricked && e.kind !== "file").map((e) => ({ question: plain(e.label).replace(/\s*\*$/, ""), type: e.options?.length ? "select" : e.kind === "textarea" ? "textarea" : "text", options: (e.options ?? []).map((o) => o.text).filter(Boolean) })),
        });
      }

      // A form that sends what is typed into it to another site is not
      // filled in and not pressed: the boxes' own form, or the button's.
      const target = press ? screen.entries.find((x) => x.n === press.el) : null;
      {
        const touched = [...actions.map((a) => screen.entries.find((x) => x.n === a.el)), target].filter(Boolean);
        if (touched.some((e) => e.posts && !allowedUrl(e.posts, chain))) {
          counts.blockedBy["form post"] = (counts.blockedBy["form post"] ?? 0) + 1;
          return end({ status: "needs_help", help_reason: "error", stop: "form posts to another site", note: `The form on this page sends what is typed into it to another site than the employer's or its hiring system's; the fall-back reader typed nothing into it${state.filled ? " on this screen" : ""}. [Submit not pressed]` });
        }
      }

      for (const a of actions) {
        const e = screen.entries.find((x) => x.n === a.el);
        if (!e) continue;
        // Never into a frame that is not the employer's or its hiring system's.
        if (!allowedUrl(e.frame.url() || "about:blank", chain)) return end({ status: "needs_help", help_reason: "error", stop: "left the employer's sites", note: "The fall-back reader stopped: a box of the form is in a frame off the employer's and its hiring system's sites. [Submit not pressed]" });
        { const t = tripped(); if (t) return end(t); }
        if (a.op === "fill") {
          const ok = await doFill(page, e, a.value, ctx.pick).catch(() => false);
          if (ok && a.retry) {
            counts.retyped = (counts.retyped ?? 0) + 1;
            if (String(a.value).trim().length >= 4) state.typed.add(String(a.value).trim());
            continue;
          }
          if (ok) {
            counts.filled++; state.filled++;
            const source = a.source ?? ctx.sourceOf?.(a.asked ?? e.label) ?? "the answer stack";
            const where = a.from === "model-mapped" ? `${source}, the box named by the model` : source;
            counts.bySource[source] = (counts.bySource[source] ?? 0) + 1;
            if (a.from === "model-mapped") counts.modelMapped = (counts.modelMapped ?? 0) + 1;
            fills.push({ label: a.from === "model-mapped" ? `${a.asked}` : e.label, source: where });
            if (["text", "email", "tel", "number", "url", "textarea", "date"].includes(e.kind) && String(a.value).trim().length >= 4) state.typed.add(String(a.value).trim());
          } else {
            counts.notHeld++;
            if (e.required) return end({ status: "needs_help", help_reason: "incomplete", stop: "a box would not take its answer", note: `The fall-back reader could not set a required item to the answer on file: ${plain(e.label).slice(0, 80)} [Submit not pressed]` });
          }
        } else if (a.op === "upload") {
          // Only ever a box for the resume (planScreen and validateActions
          // both hold to resumeBox; asked once more here, where it is done).
          if (!resumeBox(e, screen)) { reject("an upload into a box for some other paper"); continue; }
          const ok = await ctx.upload(e.frame, e).catch(() => false);
          state.uploaded.add(e.n);
          if (ok) {
            counts.uploads++; state.filled++;
            fills.push({ label: e.label || "Resume", source: "the resume" });
            const name = await loc(e).evaluate((n) => n.files?.[0]?.name ?? "").catch(() => "");
            if (name) { state.typed.add(name); state.typed.add(name.replace(/\.[a-z0-9]+$/i, "")); }
          }
        }
      }

      // A question that appears only once another is answered ("Will you
      // need sponsorship?" after "Yes"): the screen read again after its
      // boxes were filled, and where a box that was not there before now
      // asks something, the screen is planned again before any press (a
      // few times at most on one screen).
      if (actions.some((a) => a.op === "fill" || a.op === "upload") && (state.revisits ?? 0) < 3) {
        const had = new Set(screen.entries.filter((x) => FIELD_KINDS.has(x.kind) || x.kind === "file").map((x) => `${x.kind}|${x.label}`));
        const again = await readScreen(page).catch(() => null);
        const fresh = (again?.entries ?? []).filter((x) => (FIELD_KINDS.has(x.kind) || x.kind === "file") && !x.filled && !had.has(`${x.kind}|${x.label}`));
        if (fresh.length) {
          state.revisits = (state.revisits ?? 0) + 1;
          counts.revisits = (counts.revisits ?? 0) + 1;
          counts.steps--;
          // Not a screen of its own: the screens' bound is kept for screens.
          step--;
          continue;
        }
      }
      state.revisits = 0;

      if (!press) {
        return end(screen.boxes || state.filled
          ? { status: "needs_help", help_reason: "error", stop: "no control to go on", note: `No submit button found after filling ${state.filled} fields: the fall-back reader found no control it may press to go on. [Submit not pressed]` }
          : { status: "needs_help", help_reason: "no_form", stop: "no application link", note: "Never reached an application form: the fall-back reader found no application link it may follow. [Submit not pressed]" });
      }
      if (!target) return end({ status: "needs_help", help_reason: "error", stop: "lost the control", note: "The fall-back reader lost the control it meant to press. [Submit not pressed]" });
      { const t = tripped(); if (t) return end(t); }
      // A rehearsal sends nothing, and on a page nobody knows any press
      // after typing may send (a "Continue" that is the form's own last
      // step): once anything is typed, a rehearsal presses nothing at all.
      if (ctx.rehearsal && state.filled > 0) return end({ status: "needs_help", help_reason: "dry_run", stop: "rehearsed", note: "Dry run: the fall-back reader filled the form's first screen and pressed nothing after it; did not submit." });

      const before = await signature(page);
      // A press that sends: the final press, by its words; and, once
      // anything was typed, the form's own submit button whatever its words
      // say ("Next", "Continue"): a form's own submit sends what was typed
      // into it, so it goes through the gate like the final press.
      const sends = press.op === "submit" || (target.type === "submit" && state.filled > 0);
      if (sends) {
        const beforeUrl = page.url();
        const beforeText = await allText(page);
        const had = new Set(screen.entries.filter((e) => FIELD_KINDS.has(e.kind) || e.kind === "file").map((e) => `${e.kind}|${e.label}`));
        if (state.letGo) {
          // A later screen of an application the gate has already let go
          // (its first sending press was asked and written down): pressed
          // on, the final words once at most.
          if (press.op === "submit" && state.finalDone) return end({ status: "needs_help", help_reason: "unconfirmed", stop: "pressed once already", note: "The fall-back reader had already pressed this application's Submit once; it is never pressed again from here." });
          if (press.op === "submit") state.finalDone = true;
          await loc(target).scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
          await loc(target).click({ timeout: 8000 }).catch(() => {});
        } else {
          if (state.pressedFinal) return end({ status: "needs_help", help_reason: "unconfirmed", stop: "pressed once already", note: "The fall-back reader had already pressed this application's Submit once; it is never pressed again from here." });
          await loc(target).scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
          await loc(target).click({ trial: true, timeout: 4000 }).catch(() => {});
          const gate = await ctx.beforeSubmit();
          if (!gate?.ok) return end({ stop: "held at the gate", ...(gate?.outcome ?? { status: "queued", note: "Held at the Submit button, not pressed." }) });
          state.pressedFinal = true;
          counts.pressed++;
          await loc(target).click({ timeout: 8000 }).catch(() => {});
          if (press.op === "submit") state.finalDone = true;
        }
        let after = { confirmed: false };
        let onward = false;
        const t0 = Date.now();
        while (Date.now() - t0 < (ctx.confirmMs ?? 25000)) {
          await sleep(700);
          const now = await readScreen(page).catch(() => null);
          if (!now) continue;
          after = pressOutcome({ beforeUrl, afterUrl: page.url(), beforeText, afterText: await allText(page), formGone: now.boxes < 3 && !now.entries.some((e) => FIELD_KINDS.has(e.kind) && e.required), alerts: now.alerts });
          if (after.confirmed || after.refused) break;
          // Another screen of the same application: boxes that were not on
          // the one just sent. The reading goes on from there.
          if (now.entries.some((e) => (FIELD_KINDS.has(e.kind) || e.kind === "file") && !had.has(`${e.kind}|${e.label}`))) { onward = true; break; }
        }
        if (after.confirmed) {
          log(`    agent: confirmed by ${after.by === "address" ? "the portal's confirmation address" : "the employer's confirmation words"}${after.receipt ? ", a reference number shown" : ""}`);
          return end({ status: "applied", stop: "sent", evidence: { by: after.by, receipt: after.receipt } });
        }
        // Refused over its boxes by the first screen sent, the form still
        // standing: nothing was accepted. On a later screen, what went
        // before it stays sent.
        if (after.refused && !state.letGo) return end({ status: "needs_help", help_reason: "incomplete", formRefused: true, stop: "refused by the form", note: "Submit was pressed by the fall-back reader and the form refused it over its fields, the form still standing. Nothing was accepted." });
        if (after.refused) return end({ status: "needs_help", help_reason: "incomplete", stop: "a later screen refused", note: "A later screen of the form refused its boxes after the fall-back reader had sent the screens before it through the gate. What was sent may be with the employer, so it is not sent again from here." });
        if (onward) { state.letGo = true; wayOn = null; stuck = 0; continue; }
        return end({ status: "needs_help", help_reason: "unconfirmed", stop: "pressed, no confirmation", note: `Submit was pressed through the gate by the fall-back reader, and no confirmation was seen${seenNet.blocked ? " (a request the page then made to another site was refused)" : ""}. It may be with the employer, so it is not sent again from here. Look for a receipt.` });
      }
      // A way on, once anything was typed: the run's own stop is asked first
      // (told to stop, given up on, the switch off), as before a claim.
      if (state.filled > 0 && ctx.mayGoOn) {
        const held = await ctx.mayGoOn().catch(() => null);
        if (held) return end({ stop: "held before a way on", ...held });
      }
      if (target.href && !allowedUrl(target.href, chain)) { counts.blockedBy.link = (counts.blockedBy.link ?? 0) + 1; return end({ status: "needs_help", help_reason: "no_form", stop: "link off the employer's sites", note: "The application link leads off the employer's and its hiring system's sites; not followed. [Submit not pressed]" }); }
      if (target.href && press.op === "click") chain.add(registrable(hostOf(target.href)));
      wayOn = { url: page.url(), text: await allText(page) };
      const popup = context.waitForEvent("page", { timeout: 4000 }).catch(() => null);
      await loc(target).click({ timeout: 8000 }).catch(() => {});
      const tab = await popup;
      if (tab && !tab.isClosed()) {
        await tab.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
        if (!tab.isClosed() && /^https?:/i.test(tab.url()) && allowedUrl(tab.url(), chain)) { mine.add(tab); page = tab; }
      }
      const moved = await settled(page, before);
      if (!moved) {
        stuck++;
        if (stuck >= 2) return end({ status: "needs_help", help_reason: plan.missing.length ? "incomplete" : "error", stop: "the screen did not change", note: `The fall-back reader pressed on and the screen did not change twice; filled ${state.filled} fields. [Submit not pressed]` });
      } else stuck = 0;
    }
    return end({ status: "needs_help", help_reason: "error", stop: "too many screens", note: `The fall-back reader went through ${counts.steps} screens without reaching the end. [Submit not pressed]` });
  } finally {
    context.off("page", onPopup);
    await off();
  }
}
