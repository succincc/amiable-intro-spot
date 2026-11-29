// What a sign-in or registration page asks for, by shape only, and the one
// kind of account question that is never answered here.
//
// ADP's sign-in is not guessed. Where the applier meets one, what the page
// shows is written to the log as structure: the names of its steps, its
// boxes' labels and kinds, its buttons' and links' words, and the shape of
// its address with the query's values taken out. Never a value, never what
// a box holds, never anything of the person's. The next real run then shows
// the actual flow, and it is built from that.
//
// Security questions: an account form that wants them is the person's to
// answer ("needs your security-question answers"). Nothing is made up for
// them, ever.
//
// Pure, apart from readShape, which runs inside the page; so it has its own
// checks (unit.mjs) and a fixture (selftest.mjs).

/** A label, button or link text: short, digits as N, anything like an address struck out. */
export function tidyWords(t, max = 40) {
  return String(t ?? "")
    .replace(/\S+@\S+/g, "[address]")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/\d/g, "N")
    .replace(/N{2,}/g, "N")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

// The words a portal's addresses are built from; any other path part may
// name an employer or a person and is shown as "#".
const PATH_WORDS = /^(mascsr|default|mdf|recruitment|recruitment\.html|careercenter|public|rm|ext|web|login|signin|sign-in|signup|sign-up|register|registration|account|accounts|create|createaccount|auth|oauth|oauth2|authorize|identity|u|apply|application|candidate|jobs?|careers?|en|en-us|us|myjobs|selfservice|portal|index\.html|static|welcome|password|forgot|verify|otp|mfa|challenge)$/i;

/** The address by shape: known path words kept, the rest "#", the query's names without their values. */
export function pathShape(url) {
  let u;
  try {
    u = new URL(String(url ?? ""));
  } catch {
    return { host: "", path: "", query: [] };
  }
  const host = u.hostname.split(".").slice(-2).join(".");
  const path = u.pathname.split("/").filter(Boolean).map((x) => (PATH_WORDS.test(x) ? x.toLowerCase() : "#")).slice(0, 8).join("/");
  const query = [...new Set([...u.searchParams.keys()].map((k) => tidyWords(k, 20)))].slice(0, 12);
  const hash = u.hash ? u.hash.replace(/=[^&]*/g, "=").replace(/[^#/=&a-z-]/gi, "").slice(0, 30) : "";
  return { host, path, query, ...(hash ? { hash } : {}) };
}

/**
 * A raw reading of the page (readShape's) made safe to print: kinds and
 * labels and counts. Whatever the reading carried, no value comes through:
 * only the keys named here are read, and none of them is a value.
 */
export function safeShape(raw, url) {
  const r = raw ?? {};
  const fields = (Array.isArray(r.fields) ? r.fields : []).slice(0, 24).map((f) => ({
    kind: tidyWords(f?.kind ?? "", 16),
    label: tidyWords(f?.label ?? "", 40),
    ...(f?.required ? { required: true } : {}),
    ...(f?.filled ? { holds: "something" } : {}),
  }));
  const list = (xs, max = 16) => [...new Set((Array.isArray(xs) ? xs : []).map((x) => tidyWords(x, 34)).filter(Boolean))].slice(0, max);
  return {
    at: pathShape(url),
    steps: list(r.steps, 10),
    fields,
    buttons: list(r.buttons),
    links: list(r.links, 12),
    counts: {
      fields: fields.length,
      passwords: fields.filter((f) => /password/i.test(f.kind)).length,
      frames: Number.isFinite(r.frames) ? r.frames : 0,
      checks: Number.isFinite(r.checks) ? r.checks : 0,
    },
  };
}

/**
 * Read inside the page (page.evaluate / frame.evaluate). Self-contained.
 * It reads labels, kinds and words, and whether a box holds something —
 * never what it holds.
 */
export function readShape() {
  const deep = (root, out = []) => {
    for (const n of root.querySelectorAll("*")) {
      out.push(n);
      if (n.shadowRoot) deep(n.shadowRoot, out);
    }
    return out;
  };
  const all = deep(document);
  const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const words = (e) => (e.innerText || e.getAttribute("aria-label") || e.getAttribute("label") || "").replace(/\s+/g, " ").trim();
  const labelOf = (e) => {
    const byFor = e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`) : null;
    return ((byFor && byFor.innerText) || e.getAttribute("aria-label") || e.getAttribute("label") || e.getAttribute("placeholder") || (e.closest("label") && e.closest("label").innerText) || e.getAttribute("name") || e.id || "").replace(/\s+/g, " ").trim();
  };
  const boxes = all.filter((n) => /^(INPUT|SELECT|TEXTAREA|SDF-INPUT|SDF-SELECT)$/.test(n.tagName) && n.type !== "hidden" && on(n));
  return {
    steps: all.filter((n) => /^(H1|H2|H3|LEGEND)$/.test(n.tagName) || n.getAttribute("role") === "heading" || /step|progress/i.test(String(n.className || ""))).filter(on).map(words).filter((t) => t && t.length < 80).slice(0, 10),
    fields: boxes.map((n) => ({
      kind: n.tagName === "SELECT" || n.tagName === "SDF-SELECT" ? "select" : n.tagName === "TEXTAREA" ? "textarea" : (n.getAttribute("type") || "text").toLowerCase(),
      label: labelOf(n),
      required: n.required || n.getAttribute("aria-required") === "true",
      filled: n.type === "checkbox" || n.type === "radio" ? !!n.checked : String(n.value ?? "").length > 0,
    })),
    buttons: all.filter((n) => /^(BUTTON|SDF-BUTTON)$/.test(n.tagName) || (n.tagName === "INPUT" && /^(submit|button)$/i.test(n.type)) || n.getAttribute("role") === "button").filter(on).map((n) => (n.tagName === "INPUT" ? "" : words(n))).filter(Boolean),
    links: all.filter((n) => /^(A|SDF-LINK)$/.test(n.tagName) && on(n)).map(words).filter((t) => t && t.length < 40),
    frames: document.querySelectorAll("iframe").length,
    checks: Array.from(document.querySelectorAll("iframe")).filter((f) => /recaptcha|hcaptcha|turnstile|captcha|arkoselabs|datadome/i.test(f.src || "")).length,
  };
}

/** Whether a page is ADP's, by its host. */
export function isAdpHost(host) {
  return /(^|\.)adp\.com$/i.test(String(host ?? ""));
}

/** What a person is told when an ADP sign-in or registration page is met. */
export const ADP_SIGNIN_NOTE =
  "ADP asks for its own sign-in or registration here, and this program does not sign in to ADP for you. " +
  "The page's shape (its steps, box labels and buttons, no values) was recorded so ADP's real flow can be built. " +
  "Open the posting, sign in to ADP or register there, and apply.";

// A box that asks for a security question or its answer, by its own label,
// name or id: what a person sets up for themselves, never made up here.
export const SECURITY_QUESTION_RE =
  /security[\s_-]*(question|answer|q\d|a\d)|secret[\s_-]*(question|answer)|challenge[\s_-]*(question|answer)|(question|answer)[\s_-]*(for )?(account )?(recovery|security)|password[\s_-]*(hint|recovery question)|memorable[\s_-]*(word|answer|question)/i;

/** Whether a box's label, name or id is a security question or its answer. */
export function isSecurityQuestion(...texts) {
  return texts.some((t) => SECURITY_QUESTION_RE.test(String(t ?? "")));
}

/** The reason a posting is parked when a portal's account wants security questions. */
export const SECURITY_QUESTIONS_NOTE =
  "Needs your security-question answers: this portal's account form asks for security questions, and their answers are yours to choose. " +
  "Nothing is made up for them here. Open the posting, make the account there yourself, and apply.";
