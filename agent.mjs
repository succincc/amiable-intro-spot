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
//   - Navigation stays on the employer's and its hiring system's sites: the
//     chain begins at the posting's own address, grows only by a followed
//     application link to a known hiring system or the same registrable
//     domain, and is enforced on the network (page.route), so a redirect
//     or a script cannot take the browser elsewhere either.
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
import "./quiet.mjs";
import crypto from "node:crypto";
import { FIELD_SELECTOR, confirmationAddress } from "./formkit.mjs";
import { fenced, FENCE_RULE } from "./untrusted.mjs";
import { finalWords, FIELD_REFUSAL } from "./submitgate.mjs";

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
  /\b(sign ?in|log ?in|sign ?up with|continue with|apply with (linkedin|indeed|google|seek)|linkedin|indeed|google|facebook|apple|microsoft|github|sso|single sign|create (an )?account|register|forgot|password|share|tweet|email (this|a friend)|print|save (this )?job|job alert|talent (community|network)|unsubscribe|cookie|privacy|terms|back|previous|cancel|withdraw|delete|remove)\b/i;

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
// When it runs
// ---------------------------------------------------------------------------

/** Switched on by AGENT_FALLBACK=1; off by default until it has been seen on live postings. */
export const agentOn = () => process.env.AGENT_FALLBACK === "1";

/** Boards whose terms bar automating a person's account there: never read by this. */
const BOARDS = /(^|\.)(linkedin|indeed|ziprecruiter|glassdoor|monster)\.[a-z.]+$/i;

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
  if (outcome.help_reason === "no_form") return /^Never reached an application form/.test(note);
  if (outcome.help_reason === "error") return /^No submit button found after filling/.test(note);
  // Required boxes the engine could name only by their machine names
  // ("a1", "field_3"): it could not read what they ask. Never where any
  // item has words, which are the person's questions to answer.
  if (outcome.help_reason === "incomplete") {
    const items = (note.match(/Stopped before clicking:\s*(.*)$/) ?? [])[1];
    const list = String(items ?? "").split(/\s*;\s*/).filter(Boolean);
    return list.length > 0 && list.every((x) => unreadable(x));
  }
  return false;
}

// ---------------------------------------------------------------------------
// Where the browser may go
// ---------------------------------------------------------------------------

/** The registrable part of a host: the last two labels (three under a country's own second level), or the host itself for an address or one-word name. */
export function registrable(host) {
  const h = String(host ?? "").toLowerCase().replace(/\.$/, "");
  if (!h || /^\d+(\.\d+){3}$/.test(h) || !h.includes(".")) return h;
  const p = h.split(".");
  const cc = /^(co|com|org|net|gov|ac|edu)$/.test(p[p.length - 2] ?? "") && (p[p.length - 1] ?? "").length === 2;
  return p.slice(cc ? -3 : -2).join(".");
}

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };

/** The chain a posting starts with: the registrable domains of its own addresses. */
export function chainOf(job) {
  const out = new Set();
  for (const u of [job?.url, job?.apply_url]) { const h = hostOf(u); if (h) out.add(registrable(h)); }
  return out;
}

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/;
/**
 * Whether a host is on the chain, or is a hiring system's. This machine's
 * own names only where the chain began on one (a test page): an employer's
 * page that sends the browser to this machine is refused.
 */
export function allowedHost(host, chain) {
  const h = String(host ?? "").toLowerCase();
  if (!h) return false;
  if (LOOPBACK.test(h)) return [...chain].some((c) => LOOPBACK.test(c));
  return chain.has(registrable(h)) || KNOWN_ATS.test(h);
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
  const words = bare(c?.text);
  if (!words) return c?.type === "submit" && !screen.hasNext ? (screen.fields ? "submit" : "other") : "other";
  if (NEVER_PRESS.test(words)) return "never";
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
  const shape = { fields: asks || state.filled ? boxes.length : 0, filledBefore: Boolean(state.filled) };
  shape.hasNext = screen.entries.some((c) => (c.kind === "button" || c.kind === "link") && classifyControl(c, { ...shape, hasNext: false }) === "next");
  return shape;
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
  for (const e of fields) {
    if (e.filled) continue;
    // A box with no readable name: a required one is asked about; an
    // optional one only rides along when the screen is asked about anyway.
    if (unreadable(e.label)) { if (e.required) boxes.push(e.n); else if (e.kind !== "checkbox") extra.push(e.n); continue; }
    const value = await answer(e.label, e);
    if (value === null || value === undefined || String(value).trim() === "") {
      if (e.required) missing.push(e);
      continue;
    }
    actions.push({ op: "fill", el: e.n, value: String(value), from: "stack" });
  }
  for (const e of shape.fields ? screen.entries.filter((x) => x.kind === "file") : []) {
    if (e.filled || state.uploaded?.has(e.n)) continue;
    if (/cover|letter|transcript|portfolio|writing sample/i.test(e.label) && !/resume|cv/i.test(e.label)) continue;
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
  return { actions, press, unresolved: { boxes, extra, press: !press }, missing };
}

// ---------------------------------------------------------------------------
// The model: what it is shown, and what of its reply is kept
// ---------------------------------------------------------------------------

/**
 * The one prompt for one screen: what is still unreadable on it, the page's
 * own words fenced as information, the fixed schema. Every piece of the
 * page's text is fenced; the rest is this program's.
 */
export function agentPrompt(screen, unresolved, chain = null) {
  const boxes = [...unresolved.boxes, ...(unresolved.extra ?? [])].map((n) => screen.entries.find((e) => e.n === n)).filter(Boolean);
  // Only controls this program would press at all: no sign-in or third
  // party, no link off the employer's sites, nothing disabled.
  const controls = screen.entries.filter((e) => (e.kind === "button" || e.kind === "link") && !e.disabled && classifyControl(e, {}) !== "never" && (!e.href || !chain || allowedUrl(e.href, chain))).slice(0, 40);
  const lines = [];
  lines.push(
    "You help a program fill in one screen of a job application. You never write anything that goes into the form.",
    "You only choose from the numbered lists below: for each listed box with no readable name, which known fact belongs in it; and which one control moves the application on.",
    "",
    FENCE_RULE,
    "",
    `Screen text:\n${fenced("SCREEN", screen.text, 1500)}`,
  );
  if (boxes.length) {
    lines.push("", "Boxes with no readable name (number, kind, what is written near it):");
    for (const b of boxes) lines.push(`${b.n}: ${b.kind} ${fenced(`BOX${b.n}`, [b.label, b.near, b.placeholder, b.name].filter(Boolean).join(" | "), 160)}`);
    lines.push("", `Facts: ${Object.keys(CONTACT_KEYS).join(", ")}`);
  }
  if (unresolved.press) {
    lines.push("", "Controls (number, kind, words):");
    for (const c of controls) lines.push(`${c.n}: ${c.kind}${c.type === "submit" ? " (form submit)" : ""} ${fenced(`C${c.n}`, c.text, 80)}`);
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
  const s = String(text ?? "");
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
  const shape = screenShape(screen, state);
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
      kept.push({ op: "fill", el: e.n, key: a.key });
      continue;
    }
    if (a.op === "upload") {
      if (e.kind !== "file") { rejected.push("an upload into something not a file box"); continue; }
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

function readInPage({ start, fieldSelector }) {
  const txt = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const shown = (e) => {
    if (!e || !e.getBoundingClientRect) return false;
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity || 1) > 0.02;
  };
  const byId = (id) => (id ? document.getElementById(id) : null);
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
  const labelOf = (e) => {
    if (e.id) {
      const l = document.querySelector(`label[for="${CSS.escape(e.id)}"]`);
      if (l && txt(l.innerText)) return txt(l.innerText);
    }
    const lb = e.getAttribute("aria-labelledby");
    if (lb) {
      const t = txt(lb.split(/\s+/).map(byId).filter(Boolean).map((x) => x.innerText).join(" "));
      if (t) return t;
    }
    if (e.getAttribute("aria-label")) return txt(e.getAttribute("aria-label"));
    const wrap = e.closest("label");
    if (wrap) {
      const t = txt(Array.from(wrap.childNodes).filter((n) => n !== e && !(n.matches && n.matches("select, ul, [role=listbox]"))).map((n) => n.textContent).join(" "));
      if (t) return t;
    }
    return "";
  };
  const required = (e) => e.required || e.getAttribute("aria-required") === "true" || /\*\s*$/.test(labelOf(e) || near(e));
  const entries = [];
  let n = start;
  const mark = (e) => { const k = n++; e.setAttribute("data-apn-n", String(k)); return k; };
  const seenGroups = new Set();
  const all = Array.from(document.querySelectorAll(fieldSelector));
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
      const members = group ? Array.from(group.querySelectorAll("[role=radio]")) : Array.from(document.querySelectorAll(`input[type=radio][name="${CSS.escape(e.name)}"]`));
      if (!members.some(shown) && !members.some((m) => shown(m.closest("label") || m.parentElement))) continue;
      const fs = e.closest("fieldset");
      const question =
        (group && (txt(group.getAttribute("aria-label")) || txt((group.getAttribute("aria-labelledby") || "").split(/\s+/).map(byId).filter(Boolean).map((x) => x.innerText).join(" ")))) ||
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
      const list = byId(e.getAttribute("aria-controls")) || byId(e.getAttribute("aria-owns"));
      const options = list ? Array.from(list.querySelectorAll("[role=option]")).map((o) => ({ text: txt(o.innerText) || txt(o.getAttribute("aria-label")) })).filter((o) => o.text) : [];
      const holds = txt(e.value ?? e.innerText);
      entries.push({ n: mark(e), kind: "combobox", label: labelOf(e) || near(e), required: required(e), filled: Boolean(holds) && !/^(select|choose|please select|--)/i.test(holds) && options.some((o) => o.text === holds), options, list: Boolean(list) });
      continue;
    }
    if (type === "checkbox" || role === "checkbox") {
      entries.push({ n: mark(e), kind: "checkbox", label: labelOf(e) || near(e), required: required(e), filled: e.checked || e.getAttribute("aria-checked") === "true" });
      continue;
    }
    if (role === "spinbutton" || tag === "input" || tag === "textarea") {
      if (type === "password") { entries.push({ n: mark(e), kind: "password", label: "" }); continue; }
      const kind = tag === "textarea" ? "textarea" : ["email", "tel", "number", "url", "date"].includes(type) ? type : "text";
      entries.push({ n: mark(e), kind, label: labelOf(e), near: near(e), placeholder: txt(e.getAttribute("placeholder")), name: txt(e.getAttribute("name")).slice(0, 40), required: required(e), filled: Boolean(txt(e.value)), type });
    }
  }
  // A placeholder that names the box ("First name") before the words near
  // it, which may be the screen's heading; one that shows an example
  // ("you@example.com", "(555) 555-0100") after them.
  const example = (p) => /@|\d{3}|^e\.?g\.?\b|^ex(ample)?\b|\.com\b/i.test(p);
  for (const e of entries) if (e.kind !== "radio" && e.kind !== "file" && !e.label) e.label = (e.placeholder && !example(e.placeholder) ? e.placeholder : "") || e.near || e.placeholder || "";
  for (const c of Array.from(document.querySelectorAll("button, input[type=submit], input[type=button], a[href], [role=button], [role=link]"))) {
    if (!shown(c) || c.closest("[role=listbox], [role=radiogroup]")) continue;
    if (c.matches("[aria-haspopup=listbox], [role=combobox]")) continue;
    const text = txt(c.innerText || c.value || c.getAttribute("aria-label") || c.title).slice(0, 80);
    if (!text) continue;
    const href = c.tagName === "A" ? c.href : "";
    const samePage = Boolean(href) && href.split("#")[0] === location.href.split("#")[0];
    if (href && /^(javascript:|#|mailto:|tel:)/i.test(c.getAttribute("href") || "") && !c.onclick) continue;
    entries.push({ n: mark(c), kind: c.tagName === "A" || c.getAttribute("role") === "link" ? "link" : "button", text, href, samePage, type: (c.getAttribute("type") || (c.tagName === "BUTTON" && c.closest("form") ? "submit" : "")).toLowerCase(), disabled: c.disabled || c.getAttribute("aria-disabled") === "true" });
  }
  const words = Array.from(document.querySelectorAll("h1, h2, h3, h4, legend, p, li, label, [role=alert], [role=heading]")).filter(shown).map((x) => txt(x.innerText)).filter(Boolean);
  const text = Array.from(new Set(words)).join("\n").slice(0, 4000);
  const alerts = Array.from(document.querySelectorAll('[role=alert], [aria-live], .error, [class*="error" i], [aria-invalid="true"]')).filter(shown).map((x) => txt(x.innerText || x.getAttribute("aria-label"))).filter(Boolean).slice(0, 8);
  return { entries, text, alerts, next: n, boxes: document.querySelectorAll("input:not([type=hidden]), textarea, select").length };
}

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
  let start = 1;
  let best = { frame: main, boxes: -1 };
  for (const frame of frames) {
    await frame.evaluate(() => { for (const x of document.querySelectorAll("[data-apn-n], [data-apn-g]")) { x.removeAttribute("data-apn-n"); x.removeAttribute("data-apn-g"); } }).catch(() => {});
    const got = await frame.evaluate(readInPage, { start, fieldSelector: FIELD_SELECTOR }).catch(() => null);
    if (!got) continue;
    start = got.next;
    for (const e of got.entries) { e.frame = frame; entries.push(e); }
    texts.push(got.text);
    alerts.push(...got.alerts);
    if (got.boxes > best.boxes) best = { frame, boxes: got.boxes };
  }
  return { entries, text: texts.join("\n").slice(0, 6000), alerts, form: best.frame, boxes: Math.max(0, best.boxes), url: page.url() };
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
  const opts = (e.options ?? []).map((o) => ({ text: o.text, n: o.n, value: o.value }));
  const chosen = pick(opts, value, e.label);
  if (!chosen) return false;
  if (e.kind === "select") {
    await l.selectOption({ label: chosen.text }, { timeout: 4000 });
    return true;
  }
  if (e.kind === "radio") {
    const r = e.frame.locator(`[data-apn-n="${chosen.n}"]`).first();
    await r.check({ timeout: 3000 }).catch(async () => { await r.click({ timeout: 3000, force: true }); });
    const on = await r.evaluate((x) => x.checked === true || x.getAttribute("aria-checked") === "true").catch(() => false);
    return on;
  }
  if (e.kind === "combobox") {
    await l.click({ timeout: 4000 });
    await sleep(250);
    const list = await l.getAttribute("aria-controls").catch(() => null);
    const scope = list ? e.frame.locator(`[id="${list}"]`) : e.frame.locator("body");
    const opt = scope.getByRole("option", { name: chosen.text, exact: true }).first();
    await opt.click({ timeout: 4000 });
    await sleep(200);
    const holds = plain(await l.evaluate((x) => x.value ?? x.innerText).catch(() => ""));
    return holds.toLowerCase().includes(plain(chosen.text).toLowerCase());
  }
  return false;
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
 * Apply on one page, as the fall-back. `ctx`:
 *   job, chain (optional: chainOf(job)),
 *   answer(label, entry) → value | null      the candidate's answer stack
 *   pick(options, want, label) → option|null  choosing a list's line (apply.mjs bestOption)
 *   upload(frame, entry) → boolean            the resume into the box (apply.mjs attachResume)
 *   beforeSubmit() → { ok, outcome }          the gate (apply.mjs beforeFinalSubmit)
 *   model(prompt) → text | null               the shared model client, or none
 *   humanCheck(page) → boolean                a human check is showing (humancheck.mjs)
 *   maxModelCalls, maxSteps, log(line)
 * Returns the engine's outcome shape with `agent` counts beside it.
 */
export async function runAgent(page, ctx) {
  const log = ctx.log ?? (() => {});
  const chain = ctx.chain ?? chainOf(ctx.job);
  const counts = { steps: 0, modelCalls: 0, cacheHits: 0, rejected: 0, rejectedWhy: {}, blocked: 0, filled: 0, uploads: 0, pressed: 0, unknown: 0 };
  const state = { chain, filled: 0, uploaded: new Set(), pressedFinal: false };
  const maxCalls = ctx.maxModelCalls ?? 3;
  const end = (o) => ({ ...o, filled: state.filled, agent: { ...counts, rejectedWhy: { ...counts.rejectedWhy } } });
  const reject = (why) => { counts.rejected++; counts.rejectedWhy[why] = (counts.rejectedWhy[why] ?? 0) + 1; };

  // The network, held to the chain: a navigation of any frame, a redirect
  // or a new tab elsewhere is refused.
  // Per page, not per context: the worker's context goes on to its next
  // posting, whose chain is its own.
  const guard = async (route) => {
    const req = route.request();
    if (req.isNavigationRequest() && !allowedUrl(req.url(), chain)) { counts.blocked++; return route.abort("blockedbyclient"); }
    return route.fallback();
  };
  const guarded = [];
  const hold = async (p) => { guarded.push(p); await p.route("**/*", guard).catch(() => {}); };
  await hold(page);
  const context = page.context();
  const onPopup = async (p) => {
    await hold(p);
    await p.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
    if (!allowedUrl(p.url(), chain)) { counts.blocked++; await p.close().catch(() => {}); }
  };
  context.on("page", onPopup);

  try {
    let stuck = 0;
    for (let step = 0; step < (ctx.maxSteps ?? 12); step++) {
      counts.steps++;
      await page.waitForLoadState("domcontentloaded", { timeout: 10000 }).catch(() => {});
      await sleep(300);
      if (!allowedUrl(page.url(), chain)) return end({ status: "needs_help", help_reason: "error", note: "The fall-back reader stopped: the page left the employer's and its hiring system's sites. Nothing was sent from there." });
      if (ctx.humanCheck && (await ctx.humanCheck(page).catch(() => false))) {
        return end({ status: "needs_help", help_reason: "captcha", note: "The page asks for a human check; the fall-back reader does not get past one. Open the posting and apply by hand." });
      }
      const screen = await readScreen(page);
      if (screen.entries.some((e) => e.kind === "password")) {
        return end({ status: "needs_help", help_reason: "login", note: "The application asks for a sign-in; the fall-back reader never signs in or makes an account. [Submit not pressed]" });
      }
      if (screen.entries.some((e) => (e.kind === "button" || e.kind === "link") && /^(take|start|begin|launch) (the |your )?assessments?\b/i.test(bare(e.text)))) {
        return end({ status: "needs_help", help_reason: "assessment", note: "The next step is an assessment the employer sets; that one is the applicant's own. [Submit not pressed]" });
      }
      const plan = await planScreen(screen, ctx.answer, state);

      // The model, only for what is still unreadable, once a screen.
      let actions = [...plan.actions];
      let press = plan.press;
      const host = hostOf(page.url());
      if (plan.unresolved.press && !plan.unresolved.boxes.length) {
        const known = learnedPress(host, screen, plan.unresolved, chain, state);
        if (known) { press = known; counts.cacheHits++; }
      }
      const ask = plan.unresolved.boxes.length || (plan.unresolved.press && !press);
      if (ask) {
        const key = structureKey(host, screen);
        // A reply kept for the same structure is checked again against this
        // screen as it is now, as a new one would be.
        let checked = PLANS.has(key) ? validateActions({ actions: PLANS.get(key) }, screen, plan.unresolved, chain, state).kept : null;
        if (checked?.length) counts.cacheHits++;
        else if (ctx.model && counts.modelCalls < maxCalls) {
          counts.modelCalls++;
          const text = await ctx.model(agentPrompt(screen, plan.unresolved, chain)).catch(() => null);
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
            const value = await ctx.answer(CONTACT_KEYS[a.key], screen.entries.find((e) => e.n === a.el));
            if (value === null || value === undefined || String(value).trim() === "") { counts.unknown++; continue; }
            actions.push({ op: "fill", el: a.el, value: String(value), from: "model-mapped" });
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
        return end({
          status: "needs_help", help_reason: "incomplete",
          note: `The fall-back reader filled ${state.filled} fields; ${open.length} required item(s) have no answer on file (they are on the Answers page). Stopped before clicking: ${open.slice(0, 4).map((e) => plain(e.label || "a box with no name").replace(/[;|[\]]/g, ",").slice(0, 80)).join("; ")} [Submit not pressed]`.slice(0, 300),
          // For the Answers page (apply.mjs recordUnknowns): the question in
          // the employer's words and, for a list, its own lines.
          unknown: open.filter((e) => e.label && !unreadable(e.label)).map((e) => ({ question: plain(e.label).replace(/\s*\*$/, ""), type: e.options?.length ? "select" : e.kind === "textarea" ? "textarea" : "text", options: (e.options ?? []).map((o) => o.text).filter(Boolean) })),
        });
      }

      for (const a of actions) {
        const e = screen.entries.find((x) => x.n === a.el);
        if (!e) continue;
        if (a.op === "fill") {
          const ok = await doFill(page, e, a.value, ctx.pick).catch(() => false);
          if (ok) { counts.filled++; state.filled++; }
          else if (e.required) {
            return end({ status: "needs_help", help_reason: "incomplete", note: `The fall-back reader could not set a required item to the answer on file: ${plain(e.label).slice(0, 80)} [Submit not pressed]` });
          }
        } else if (a.op === "upload") {
          const ok = await ctx.upload(e.frame, e).catch(() => false);
          state.uploaded.add(e.n);
          if (ok) { counts.uploads++; state.filled++; }
        }
      }

      if (!press) {
        return end(screen.boxes || state.filled
          ? { status: "needs_help", help_reason: "error", note: `No submit button found after filling ${state.filled} fields: the fall-back reader found no control it may press to go on. [Submit not pressed]` }
          : { status: "needs_help", help_reason: "no_form", note: "Never reached an application form: the fall-back reader found no application link it may follow. [Submit not pressed]" });
      }
      const target = screen.entries.find((x) => x.n === press.el);
      if (!target) return end({ status: "needs_help", help_reason: "error", note: "The fall-back reader lost the control it meant to press. [Submit not pressed]" });

      const before = await signature(page);
      if (press.op === "submit") {
        if (state.pressedFinal) return end({ status: "needs_help", help_reason: "unconfirmed", note: "The fall-back reader had already pressed this application's Submit once; it is never pressed again from here." });
        const beforeUrl = page.url();
        const beforeText = await allText(page);
        await loc(target).scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
        await loc(target).click({ trial: true, timeout: 4000 }).catch(() => {});
        const gate = await ctx.beforeSubmit();
        if (!gate?.ok) return end({ ...(gate?.outcome ?? { status: "queued", note: "Held at the Submit button, not pressed." }) });
        state.pressedFinal = true;
        counts.pressed++;
        await loc(target).click({ timeout: 8000 }).catch(() => {});
        let seen = { confirmed: false };
        const t0 = Date.now();
        while (Date.now() - t0 < (ctx.confirmMs ?? 25000)) {
          await sleep(700);
          const after = await readScreen(page).catch(() => null);
          if (!after) continue;
          seen = pressOutcome({ beforeUrl, afterUrl: page.url(), beforeText, afterText: await allText(page), formGone: after.boxes < 3 && !after.entries.some((e) => FIELD_KINDS.has(e.kind) && e.required), alerts: after.alerts });
          if (seen.confirmed || seen.refused) break;
        }
        if (seen.confirmed) {
          log(`    agent: confirmed by ${seen.by === "address" ? "the portal's confirmation address" : "the employer's confirmation words"}${seen.receipt ? ", a reference number shown" : ""}`);
          return end({ status: "applied", evidence: { by: seen.by, receipt: seen.receipt } });
        }
        if (seen.refused) return end({ status: "needs_help", help_reason: "incomplete", formRefused: true, note: "Submit was pressed and the form refused it over its fields, the form still standing. Nothing was accepted." });
        return end({ status: "needs_help", help_reason: "unconfirmed", note: "Submit was pressed through the gate, and no confirmation was seen. It may be with the employer, so it is not sent again from here. Look for a receipt." });
      }
      if (target.href && !allowedUrl(target.href, chain)) { counts.blocked++; return end({ status: "needs_help", help_reason: "no_form", note: "The application link leads off the employer's and its hiring system's sites; not followed. [Submit not pressed]" }); }
      if (target.href && press.op === "click") chain.add(registrable(hostOf(target.href)));
      const popup = context.waitForEvent("page", { timeout: 4000 }).catch(() => null);
      await loc(target).click({ timeout: 8000 }).catch(() => {});
      const tab = await popup;
      if (tab && !tab.isClosed() && allowedUrl(tab.url(), chain)) { page = tab; await page.waitForLoadState("domcontentloaded").catch(() => {}); }
      const moved = await settled(page, before);
      if (!moved) {
        stuck++;
        if (stuck >= 2) return end({ status: "needs_help", help_reason: plan.missing.length ? "incomplete" : "error", note: `The fall-back reader pressed on and the screen did not change twice; filled ${state.filled} fields. [Submit not pressed]` });
      } else stuck = 0;
    }
    return end({ status: "needs_help", help_reason: "error", note: `The fall-back reader went through ${counts.steps} screens without reaching the end. [Submit not pressed]` });
  } finally {
    context.off("page", onPopup);
    for (const p of guarded) await p.unroute("**/*", guard).catch(() => {});
  }
}
