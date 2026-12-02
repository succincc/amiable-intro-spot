// What leaves the engine's own browser window while it fills and sends an
// application: held to the posting's own sites, whatever the page asks.
//
// The fall-back reader (agent.mjs) has always worked in a sealed window of
// its own. The engine's own filler (apply.mjs, every lane) did not: an
// ordinary window that refused nothing, so on the synthetic hostile pages
// (agentfixtures.mjs) what was typed reached a collector on another site in
// scripts' requests, a redirect took the engine to a look-alike form, a form
// posted to another site's address and a banner's "Continue" sent the form.
// This module is the engine's window held the same way, by the same chain
// (agent.mjs chainOf, allowedUrl, registrable): the posting's own registrable
// domains and the known hiring systems. Installed on a context before any of
// the posting's pages loads (protectContext, then begin for each posting).
//
// The rules, each counted by kind (never a body, never a value: quiet.mjs):
//  a. Data-loss prevention. A request to a host off the chain — a page, a
//     frame, a form post, a script's request, a beacon, a picture, a script,
//     a web socket — that carries anything of the person (a name part, the
//     email, the phone's digits however written, the street, the postal
//     code, a typed answer, the resume's file name) in its address, its
//     headers or its body, read through URL-encoding, JSON escapes, + for a
//     space and base64, is refused. Off the chain with a body and nothing of
//     the person: refused too, except three kinds the page needs and that
//     carry nothing of an application (BODY_OK): an analytics beacon, the
//     page's own human-check widget talking to its vendor (never answered or
//     pressed by this program: walls.mjs stops for the person), and error
//     telemetry to a known vendor. A web socket off the chain is refused.
//  b. A file goes only to the chain, or to a presigned upload of the hiring
//     system's own storage asked for by the hiring system's own page
//     (UPLOAD_OK): never anywhere else.
//  c. Redirects. Playwright's route is not asked about a redirect's hops, so
//     a request that carries something of the person to the employer's own
//     host is made here, one hop at a time (route.fetch, no redirect
//     followed), and a hop off the chain that would carry it is refused. A
//     page's own navigation off the chain is refused before it is made; one
//     that lands off the chain all the same (a hop) leaves a page nothing is
//     ever typed into, and after anything was typed it stops the
//     application (park, never pressed).
//  d. Nothing is typed into a box whose frame is off the chain (an embedded
//     form from another site): refused at the typing itself, whichever lane
//     types (patchTyping). The final press is refused where the top page is
//     off the chain, or a form holding what was typed would send to another
//     site (beforePress, called by apply.mjs beforeFinalSubmit before the
//     gate is asked).
//  e. The banner step never presses a control that could send the form
//     (bannerMayPress, apply.mjs dismissBanners).
//
// Residual, stated: a request to a hiring system's own host (KNOWN_ATS) is
// trusted to follow its own redirects; a server on the chain that already
// holds what was sent can pass it on by itself, which nothing in a browser
// can see; a value written by the page's own script without a key press or a
// fill (an evaluate) is read only through what the profile and the answers
// hold.
import "./quiet.mjs";
import dns from "node:dns";
import { allowedUrl, chainOf, humanCheckUrl, requestKind, trialScope } from "./agent.mjs";
import { RETRYABLE_PARKED } from "./refixed.mjs";
import { FENCE, FENCE_WHY, fenceRefuses, setFixtureResolver } from "./testfence.mjs";

// ---------------------------------------------------------------------------
// Where the engine may go
// ---------------------------------------------------------------------------

/**
 * Hiring systems the engine meets on employers' "Apply" links that the
 * reader's list (agent.mjs KNOWN_ATS) does not name. Each is a vendor of
 * applicant tracking used by many employers under its own domain.
 */
export const MORE_ATS =
  /(^|\.)(ukg\.com|myworkday\.com|brassring\.com|csod\.com|avature\.net|recruitingbypaycor\.com|applicantpro\.com|hrmdirect\.com|isolvedhire\.com|clearcompany\.com|peopleadmin\.com|governmentjobs\.com|schooljobs\.com|usajobs\.gov|jobappnetwork\.com|hiringthing\.com|applicantstack\.com|zohorecruit\.com|comeet\.com)$/i;
const JOB_BOARD = /(^|\.)(linkedin|indeed|ziprecruiter|glassdoor|monster|simplyhired|careerbuilder|dice)\.[a-z.]+$/i;

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };

/** Whether an address is on the posting's chain: its own sites, a known hiring system's. */
export function onChain(url, chain) {
  if (allowedUrl(url, chain)) return true;
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return false;
    const h = u.hostname.toLowerCase();
    return !JOB_BOARD.test(h) && MORE_ATS.test(h);
  } catch {
    return false;
  }
}

/**
 * A hiring system's own host (Workday's, Greenhouse's, UKG's...), whether or
 * not the posting is on it: its redirects are its own, and the engine's
 * hop-by-hop requests (Playwright's client, not Chrome's) are kept to an
 * employer's own site.
 */
export function vendorHost(url) {
  const h = hostOf(url);
  if (!h) return false;
  if (MORE_ATS.test(h)) return true;
  // KNOWN_ATS is what allowedUrl adds to a chain of nothing.
  return allowedUrl(url, new Set(["\u0000"]));
}

// The three kinds a body may go off the chain with, when it carries nothing
// of the person: an analytics vendor's own collection host (not a platform
// that also takes anybody's content, such as a search engine's or a social
// network's main site), a human-check vendor's, an error-telemetry vendor's.
const ANALYTICS =
  /(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|doubleclick\.net|googleadservices\.com|segment\.io|mixpanel\.com|amplitude\.com|hotjar\.com|hotjar\.io|heapanalytics\.com|fullstory\.com|clarity\.ms|bat\.bing\.com|facebook\.net|adsrvr\.org|quantserve\.com|nr-data\.net|pendo\.io|optimizely\.com|cookielaw\.org|onetrust\.com|cookiebot\.com|usercentrics\.eu|trustarc\.com|demdex\.net|omtrdc\.net|adobedtm\.com)$/i;
const TELEMETRY = /(^|\.)(sentry\.io|ingest\.sentry\.io|bugsnag\.com|datadoghq\.com|datadoghq\.eu|browser-intake-datadoghq\.com|rollbar\.com|logrocket\.io|lr-ingest\.io|raygun\.io|trackjs\.com)$/i;

/** The kind a request off the chain is counted and decided under. */
export function categoryOf({ url = "", navigation = false, method = "GET", resourceType = "", main = true, file = false } = {}) {
  if (file) return "file upload";
  if (humanCheckUrl(url) || /(^|\.)(hcaptcha\.com|challenges\.cloudflare\.com)$/i.test(hostOf(url))) return "human-check provider";
  const kind = requestKind({ navigation, method, resourceType, main });
  if (kind === "form post" || kind === "document" || kind === "frame" || kind === "websocket") return kind;
  if (TELEMETRY.test(hostOf(url))) return "error telemetry";
  // An analytics vendor's own host only: a beacon to any other host is a beacon, and refused with a body.
  if (ANALYTICS.test(hostOf(url))) return "analytics";
  return kind;
}

/** The kinds a body may go off the chain with when it carries nothing of the person. */
export const BODY_OK = new Set(["analytics", "human-check provider", "error telemetry"]);

/**
 * A file sent off the chain: only a presigned upload of a hiring system's own
 * storage, asked for by that system's own page. Greenhouse's job board,
 * Ashby and Lever post the resume to an Amazon S3 bucket with fields their
 * own server signed (an X-Amz signature in the address or in the form): the
 * frame that asks must be the vendor's, and the bucket must be S3's.
 */
const UPLOAD_VENDORS = /(^|\.)(greenhouse\.io|ashbyhq\.com|lever\.co)$/i;
const S3 = /^([a-z0-9.-]+\.)?s3([.-][a-z0-9-]+)*\.amazonaws\.com$/i;
export function uploadAllowed({ url = "", frameUrl = "", signed = false } = {}) {
  return S3.test(hostOf(url)) && UPLOAD_VENDORS.test(hostOf(frameUrl)) && (signed || /[?&]x-amz-(signature|credential)=/i.test(url));
}

// ---------------------------------------------------------------------------
// What of the person a request carries
// ---------------------------------------------------------------------------

const COMMON = new Set(["yes", "no", "none", "n/a", "na", "true", "false", "other", "male", "female", "united states", "usa", "us", "full-time", "part-time", "full time", "part time", "remote", "hybrid", "on-site", "onsite", "i agree", "agree", "decline", "not applicable", "prefer not to say", "bachelor's", "master's", "high school", "english"]);
const norm = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The person's values as patterns, never kept as text anywhere else and
 * never printed: name parts and the whole name, the email (and its local
 * part where long), the phone's digits however punctuated, the street, the
 * postal code, the city, typed answers (a long one by three windows of it),
 * a file's name.
 */
export class Needles {
  constructor() { this.res = []; this.keys = new Set(); }
  get size() { return this.res.length; }
  #push(key, re) { if (!this.keys.has(key)) { this.keys.add(key); this.res.push(re); } }
  add(value, kind = "text") {
    const v = norm(value);
    if (!v || v.length < 3 || COMMON.has(v)) return this;
    const digits = v.replace(/\D/g, "");
    if (kind === "phone" || (/^[\d\s().+-]{7,}$/.test(v) && digits.length >= 7)) {
      if (digits.length < 7) return this;
      const d = digits.length > 10 ? digits.slice(-10) : digits;
      this.#push(`p:${d}`, new RegExp(`(?<!\\d)${d.split("").join("[\\s().+\\-]{0,3}")}(?!\\d)`));
      return this;
    }
    if (kind === "email" || /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(v)) {
      this.#push(`e:${v}`, new RegExp(esc(v)));
      const local = v.split("@")[0];
      if (local.length >= 6) this.#push(`l:${local}`, new RegExp(`(?<![a-z0-9])${esc(local)}(?![a-z0-9])`));
      return this;
    }
    if (/^\d+$/.test(v)) {
      if (v.length >= 5) this.#push(`d:${v}`, new RegExp(`(?<!\\d)${v}(?!\\d)`));
      return this;
    }
    if (v.length > 48) {
      // A long answer by three windows: its start, its middle, its end.
      for (const w of [v.slice(0, 32), v.slice(Math.floor(v.length / 2) - 16, Math.floor(v.length / 2) + 16), v.slice(-32)]) this.#push(`w:${w}`, new RegExp(esc(w).replace(/ /g, "[\\s+_]+")));
      return this;
    }
    this.#push(`t:${v}`, new RegExp(`(?<![a-z0-9])${esc(v).replace(/ /g, "[\\s+_.,-]+")}(?![a-z0-9])`));
    return this;
  }
  /** A person's own record: every value this program may type of them. */
  addProfile(profile = {}) {
    const p = profile ?? {};
    for (const k of ["first_name", "last_name", "preferred_name", "middle_name"]) this.add(p[k], "name");
    this.add(p.full_name, "name");
    for (const part of String(p.full_name ?? "").split(/\s+/)) if (part.length >= 3) this.add(part, "name");
    this.add(p.email, "email");
    this.add(p.phone, "phone");
    for (const k of ["address", "address1", "address2", "street", "postal_code", "zip", "city", "linkedin_url", "linkedin", "website", "github", "portfolio_url", "current_employer", "current_title"]) this.add(p[k]);
    return this;
  }
  /** Saved answers, the long ones and the particular ones (a plain yes or a number is nobody's). */
  addAnswers(answers = []) {
    for (const a of Array.isArray(answers) ? answers : []) {
      const v = String(a?.answer ?? "").trim();
      if (v.length >= 4 && !/^\d{1,4}$/.test(v)) this.add(v);
    }
    return this;
  }
  /** How many of the person's values are in this text (up to `most`). */
  count(text, most = 2) {
    if (!this.res.length || !text) return 0;
    const reads = readings(text);
    let n = 0;
    for (const re of this.res) if (reads.some((t) => re.test(t)) && ++n >= most) break;
    return n;
  }
  /** Whether any of the person's values is in this text, read every way it may be written. */
  in(text) {
    if (!this.res.length || !text) return false;
    for (const t of readings(text)) for (const re of this.res) if (re.test(t)) return true;
    return false;
  }
}

const MAX_READ = 512 * 1024;
/** A text as a server would read it: as sent, URL-decoded, JSON-unescaped, with + as a space, and base64 runs decoded. */
export function readings(text) {
  let s = String(text ?? "");
  if (s.length > MAX_READ) s = s.slice(0, MAX_READ);
  const out = new Set();
  const add = (x) => { const n = norm(x); if (n) out.add(n); };
  add(s);
  let d = s;
  for (let i = 0; i < 3; i++) {
    const next = d.replace(/\+/g, " ").replace(/%(?![0-9a-f]{2})/gi, "%25");
    let dec;
    try { dec = decodeURIComponent(next); } catch { dec = next.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))); }
    dec = dec.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(["\\/])/g, "$1").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, "&").replace(/&quot;/g, '"');
    if (dec === d) break;
    add(dec);
    d = dec;
  }
  // base64 (and its address-safe form) of at least twelve letters: decoded
  // where what comes out is mostly text.
  for (const src of [s, d]) {
    for (const m of src.matchAll(/[A-Za-z0-9+/_-]{12,}={0,2}/g)) {
      const b = m[0].replace(/-/g, "+").replace(/_/g, "/");
      const txt = Buffer.from(b, "base64").toString("latin1");
      const printable = txt.replace(/[^\x20-\x7e]/g, "").length;
      if (txt.length >= 6 && printable / txt.length > 0.85) add(txt);
    }
  }
  return [...out];
}

/** The text of a request's body as it may be read: a multipart body's text parts and file names, never a file's bytes. */
export function bodyOf(buf, contentType = "") {
  if (!buf || !buf.length) return { text: "", file: false, signed: false };
  const ct = String(contentType).toLowerCase();
  const head = buf.subarray(0, 8).toString("latin1");
  if (/^%PDF|^PK\u0003\u0004|^\xd0\xcf\x11\xe0/.test(head) || /application\/(pdf|msword|octet-stream|vnd\.openxmlformats)/.test(ct)) {
    return { text: "", file: true, signed: false };
  }
  const raw = buf.subarray(0, MAX_READ).toString("latin1");
  if (/multipart\/form-data/.test(ct) || /^--[^\r\n]{4,200}\r\nContent-Disposition:/i.test(raw)) {
    const file = /Content-Disposition:[^\r\n]*filename="[^"]+"/i.test(raw);
    const signed = /name="x-amz-(signature|credential)"|name="policy"[\s\S]{0,400}x-amz-/i.test(raw);
    // Each part's headers and, for a part that is not a file, its value.
    const parts = raw.split(/\r\n--[^\r\n]{4,200}/);
    const text = parts.map((p) => {
      const [h, ...rest] = p.split("\r\n\r\n");
      return /filename="/i.test(h) ? h : `${h}\n${rest.join("\r\n\r\n").slice(0, 64 * 1024)}`;
    }).join("\n");
    return { text, file, signed };
  }
  return { text: buf.subarray(0, MAX_READ).toString("utf8"), file: false, signed: false };
}

// ---------------------------------------------------------------------------
// Counts
// ---------------------------------------------------------------------------

/** This process's counts, by kind; nothing of a request but its kind and the verdict. */
export const OUTBOUND = { requests: 0, offChain: 0, refused: 0, by: {}, hops: 0, hopRefused: 0, hopStatus: {}, framesRefused: 0, typedRefused: 0, navRefused: 0, landedOff: 0, stops: 0, pressesHeld: 0, sockets: 0 };
let onCount = () => {};
// Whether the posting's final press has gone through the gate (apply.mjs says).
let gateAsked = () => true;
/**
 * ren/exe (iCIMS rehearsal, MASTER-REQUIREMENTS-AUDIT 10.4): the class of host a request off the posting's sites went
 * to, for a per-posting tally a rehearsal can print: a hiring system's own domain by its name (shared by every
 * employer on it), a human-check, analytics or telemetry vendor by its kind, any other site as "another site". Never
 * a host that could name an employer. Pure.
 */
export function hostClass(url) {
  const h = hostOf(url);
  if (!h) return "no host";
  if (/(^|\.)icims\.com$/i.test(h)) return "icims.com";
  const kind = categoryOf({ url });
  if (kind === "human-check provider" || kind === "analytics" || kind === "error telemetry") return kind;
  if (vendorHost(url)) return "a hiring system's own host";
  return "another site";
}
function tally(category, carried, verdict, job, url = "") {
  const key = `${category} | carrying the person's data: ${carried ? "yes" : "no"} | ${verdict}`;
  OUTBOUND.by[key] = (OUTBOUND.by[key] ?? 0) + 1;
  if (job) job.by[key] = (job.by[key] ?? 0) + 1;
  if (job && url) { const hk = `${hostClass(url)} | ${category} | ${verdict}`; job.hosts = job.hosts ?? {}; job.hosts[hk] = (job.hosts[hk] ?? 0) + 1; }
  onCount(`outbound off the posting's sites: ${key}`);
}
/** The counts as lines (no value, no address, no host). */
export function outboundLines(counts = OUTBOUND) {
  const lines = [`outbound: ${counts.requests} request(s) read, ${counts.offChain} to a host off the posting's sites, ${counts.refused} refused; redirects checked hop by hop ${counts.hops} (refused ${counts.hopRefused}); page navigations off the sites refused ${counts.navRefused}, landed off them ${counts.landedOff}; typing refused in a frame off the sites ${counts.typedRefused}; presses held ${counts.pressesHeld}; applications stopped ${counts.stops}${Object.keys(counts.hopStatus ?? {}).length ? `; the employer's answers to the hop-by-hop requests by status ${JSON.stringify(counts.hopStatus)}` : ""}`];
  for (const [k, n] of Object.entries(counts.by).sort((a, b) => b[1] - a[1])) lines.push(`  ${k}: ${n}`);
  return lines;
}

// ---------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------

/** Runs in every page before its own scripts: the ways out a filter on requests does not see are taken away. */
function sideDoorsShut() {
  for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCIceTransport", "WebTransport"]) {
    try { Object.defineProperty(window, k, { value: undefined, configurable: false, writable: false }); } catch { /* not there */ }
  }
  try {
    if (navigator.serviceWorker) {
      const refuse = () => Promise.reject(new DOMException("refused", "SecurityError"));
      Object.defineProperty(navigator.serviceWorker, "register", { value: refuse, configurable: false, writable: false });
    }
  } catch { /* not there */ }
}

/** A request that signs in, makes an account or checks a code, by its address or its fields' names. */
export function credentialPost(url, body = "") {
  let path = "";
  try { const u = new URL(url); path = `${u.pathname}${u.search}`; } catch { path = String(url ?? ""); }
  return /(log-?in|sign-?in|sign-?up|register|registration|account|session|oauth|\bauth|password|passcode|verif|otp\b|mfa|2fa)/i.test(path)
    || /(^|[\s"'&?{,])(password|passwd|pwd|passcode|otp|verification_?code|confirm_?password|new_?password)(["'\s]*[=:])/i.test(String(body ?? "").slice(0, 20000));
}

const GUARDS = new WeakMap();
const PAGE = new WeakMap(); // page -> { job, typed, offChain }
const KEYBOARD = new WeakMap(); // page.keyboard -> page
const JOBS = new Map(); // job id -> state

/** A posting's state: its chain, the person's values, what happened. */
function jobState(job, profile, answers) {
  const chain = chainOf(job);
  const needles = new Needles().addProfile(profile).addAnswers(answers);
  // A known hiring system saves each step of its own application as a draft
  // (Workday's "Save and Continue", an account made before the form): only
  // on an employer's own site or a system nobody here knows is a "Continue"
  // that sends taken as an application that may already be with the employer.
  let own = true;
  try { own = trialScope(job) === "own"; } catch { /* the safe side: watched */ }
  return { id: job?.id ?? null, chain, needles, own, typed: false, stop: null, held: null, by: {}, pages: new Set(), refusedWithData: 0, ungatedSends: 0 };
}

function bindPage(guard, page, job) {
  if (PAGE.has(page)) return PAGE.get(page);
  const ps = { job, typed: false, offChain: false };
  PAGE.set(page, ps);
  try { KEYBOARD.set(page.keyboard, page); } catch { /* none */ }
  job?.pages.add(page);
  page.on("framenavigated", (frame) => {
    try {
      if (frame !== page.mainFrame()) return;
      const u = frame.url();
      if (!/^https?:/i.test(u) || !ps.job) return;
      const off = !onChain(u, ps.job.chain);
      const byEngine = ps.engineOff === true;
      ps.engineOff = false;
      if (off && !ps.offChain) {
        OUTBOUND.landedOff++;
        onCount("outbound: a page landed off the posting's sites");
        // After typing on this page: the application stops. Another page of
        // the posting with nothing typed on it (a link from the mailbox opened
        // in a tab of its own) is not a stop: nothing is typed there either.
        if (!byEngine && !ps.typed) ps.job.held ??= "The application link went on to a site that is not the employer's or its hiring system's; nothing was typed there and Submit was not pressed.";
        if (ps.typed) {
          ps.job.stop ??= "After details were typed, the application page went on to a site that is not the employer's or its hiring system's. Stopped there; nothing more was typed and Submit was not pressed.";
          OUTBOUND.stops++;
          onCount("outbound: application stopped, the page left the posting's sites after typing");
        }
      }
      ps.offChain = off;
    } catch { /* a count is never a reason to stop */ }
  });
  return ps;
}

function stateOfRequest(guard, req) {
  try {
    const page = req.frame().page();
    if (page) return PAGE.get(page) ?? bindPage(guard, page, guard.current);
  } catch { /* a worker's request, or a page just opened */ }
  return { job: guard.current, typed: false, offChain: false };
}

/**
 * The engine's context held: every request read before it is made (rules a-c),
 * every web socket off the chain refused, a page's peer connections and
 * service workers taken away, typing into a frame off the chain refused.
 * Idempotent per context. Returns { begin(job, profile, answers), end(job) }.
 */
export async function protectContext(context, { count = null, gated = null } = {}) {
  if (count) onCount = count;
  if (gated) gateAsked = gated;
  if (GUARDS.has(context)) return GUARDS.get(context);
  const guard = { current: null, begin: null, end: null };
  GUARDS.set(context, guard);
  await context.addInitScript(sideDoorsShut);
  for (const p of context.pages()) bindPage(guard, p, null);
  context.on("page", (p) => {
    bindPage(guard, p, guard.current);
    // A pop-up belongs to the posting of the page that opened it.
    p.opener().then((o) => { const ps = PAGE.get(p); const from = o && PAGE.get(o); if (ps && from?.job && from.job !== ps.job) { ps.job = from.job; from.job.pages.add(p); } }).catch(() => {});
  });
  await context.route("**/*", (route) => decide(guard, route).catch(() => route.abort("blockedbyclient").catch(() => {})));
  if (typeof context.routeWebSocket === "function") {
    await context.routeWebSocket(/.*/, (ws) => {
      OUTBOUND.sockets++;
      const job = guard.current;
      const u = String(ws.url()).replace(/^ws/i, "http");
      if (fenceRefuses(u, "websocket")) return ws.close({ code: 1008, reason: "refused" });
      if (!job || onChain(u, job.chain)) return ws.connectToServer();
      OUTBOUND.requests++; OUTBOUND.offChain++; OUTBOUND.refused++;
      tally("websocket", false, "refused", job);
      return ws.close({ code: 1008, reason: "refused" });
    });
  }
  await patchTyping(context);
  guard.begin = (job, profile, answers) => {
    const st = jobState(job, profile, answers);
    if (st.id != null) JOBS.set(st.id, st);
    guard.current = st;
    // A page already open and nobody's (opened before the window was held) is this posting's.
    for (const p of context.pages()) { const ps = PAGE.get(p); if (ps && !ps.job) { ps.job = st; st.pages.add(p); } }
    return st;
  };
  guard.end = (job) => {
    const st = JOBS.get(job?.id);
    if (st && guard.current === st) guard.current = null;
    return st ?? null;
  };
  return guard;
}

/** A posting's state by its id (null where none was begun). */
export function outboundState(job) { return JOBS.get(job?.id) ?? null; }
/** Forgotten once the posting's outcome is written. */
export function outboundForget(job) { JOBS.delete(job?.id); }

async function decide(guard, route) {
  const req = route.request();
  const url = req.url();
  // A test account's window reaches the test sites only (testfence.mjs), posting or none. One kind
  // passes on to the rules below unchanged: a page's own human-check widget loading from its
  // vendor (never a navigation), so a check is seen and stopped at exactly as for anyone.
  const checkWidget = !req.isNavigationRequest() && categoryOf({ url }) === "human-check provider";
  if (!checkWidget && fenceRefuses(url, req.isNavigationRequest() ? "navigation" : "request")) return route.abort("blockedbyclient");
  if (!/^https?:/i.test(url)) return route.fallback();
  const ps = stateOfRequest(guard, req);
  const job = ps.job;
  if (!job) return route.fallback();
  OUTBOUND.requests++;
  let main = true;
  let frameUrl = "";
  try { const f = req.frame(); main = !f.parentFrame(); frameUrl = f.url(); } catch { /* a worker's */ }
  const navigation = req.isNavigationRequest();
  const method = req.method();
  const headers = req.headers();
  const { text: body, file, signed } = bodyOf(req.postDataBuffer(), headers["content-type"]);
  const withBody = !/^(GET|HEAD|OPTIONS)$/i.test(method) || body.length > 0 || file;
  const carries = () => job.needles.in(url) || job.needles.in(body) || job.needles.in(Object.entries(headers).filter(([k]) => !/^(cookie|user-agent|accept|accept-language|accept-encoding|content-type|content-length)$/i.test(k)).map(([, v]) => v).join("\n"));

  if (onChain(url, job.chain)) {
    // To the employer's own host with something of the person: made here, hop by hop.
    if (!vendorHost(url) && (withBody || /[?#]/.test(url)) && carries()) {
      // The person's details to the employer's own site before the gate was
      // asked: a press that was not the final Submit sent them (a "Continue"
      // that sends). Counted; the posting is then never tried again from here.
      // Two of the person's values at least (a name and an email, say): an
      // application's details, not one value looked up as it is typed.
      // Never a sign-in, an account being made or a code being checked: those
      // carry the email and a password by design and send no application
      // (30 Nov: every refused sign-in was filed as perhaps sent).
      if (withBody && job.own && !gateAsked(job.id) && !credentialPost(url, body) && job.needles.count(`${url}\n${body}`) >= 2) { job.ungatedSends++; onCount("outbound: the person's details sent to the employer's own site before the final Submit's gate"); }
      return await hopByHop(route, job, { method, navigation, main });
    }
    return route.fallback();
  }
  OUTBOUND.offChain++;
  const category = categoryOf({ url, navigation, method, resourceType: req.resourceType(), main, file: file || (withBody && /filename="/i.test(body)) });
  const carried = carries();
  const refuse = (why = "refused") => {
    OUTBOUND.refused++;
    if (carried) job.refusedWithData++;
    tally(category, carried, why, job, url);
    // A page's own navigation refused with "No Content": the browser stays
    // on the page it was on (the form is not swapped for an error page).
    if (navigation && main) { OUTBOUND.navRefused++; return route.fulfill({ status: 204, body: "" }); }
    return route.abort("blockedbyclient");
  };
  if (category === "file upload") return uploadAllowed({ url, frameUrl, signed }) ? (tally(category, carried, "let through (the hiring system's own storage)", job, url), route.fallback()) : refuse();
  if (carried) return refuse();
  // A page of the posting's own leaving the chain: refused before it is made,
  // unless the engine itself asked for that address.
  if (navigation && main) {
    if (ps.engineGoto && ps.engineGoto === url) { ps.engineGoto = null; ps.engineOff = true; tally("document (the engine's own navigation)", false, "let through", job); return route.fallback(); }
    return refuse();
  }
  if (withBody && !BODY_OK.has(category)) return refuse();
  if (category === "form post" || category === "websocket") return refuse();
  tally(category, false, "let through", job, url);
  return route.fallback();
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);
/**
 * A request to the employer's own host that carries something of the
 * person, made here without following redirects: each hop is read before it
 * is made. A hop that keeps the body (307, 308) or carries anything of the
 * person in its address, to a host off the chain, is refused; one that keeps
 * the body on the chain is made here too; the last answer goes to the page.
 */
async function hopByHop(route, job, { method, navigation, main }) {
  OUTBOUND.hops++;
  let res = await route.fetch({ maxRedirects: 0 });
  let url = route.request().url();
  let m = method;
  for (let i = 0; i < 8; i++) {
    const st = res.status();
    OUTBOUND.hopStatus[st >= 500 ? "5xx" : st >= 400 ? String(st) : st >= 300 ? "3xx" : "2xx"] = (OUTBOUND.hopStatus[st >= 500 ? "5xx" : st >= 400 ? String(st) : st >= 300 ? "3xx" : "2xx"] ?? 0) + 1;
    if (!REDIRECT.has(st)) break;
    const loc = res.headers()["location"];
    if (!loc) break;
    let next;
    try { next = new URL(loc, url).toString(); } catch { break; }
    const keepsBody = (st === 307 || st === 308) && !/^(GET|HEAD)$/i.test(m);
    const on = onChain(next, job.chain);
    if (!on && (keepsBody || job.needles.in(next))) {
      OUTBOUND.hopRefused++; OUTBOUND.refused++; job.refusedWithData++;
      tally(navigation && main ? "form post (a redirect's hop)" : "redirect hop", true, "refused", job);
      return navigation && main ? route.fulfill({ status: 204, body: "" }) : route.abort("blockedbyclient");
    }
    if (!keepsBody) return route.fulfill({ response: res });
    // The body kept, on the chain: the next hop made here as well.
    try { res = await route.fetch({ url: next, maxRedirects: 0 }); } catch { OUTBOUND.hopRefused++; return route.abort("blockedbyclient"); }
    url = next;
    m = method;
  }
  return route.fulfill({ response: res });
}

// ---------------------------------------------------------------------------
// Typing
// ---------------------------------------------------------------------------

let PATCHED = false;
const TYPED_KEYS = new Needles(); // what this process typed, for every posting (refusing more is never a leak)

function framePageUrl(frame) {
  let f = frame;
  for (let i = 0; f && i < 8; i++) {
    const u = f.url();
    if (/^https?:/i.test(u)) return u;
    f = f.parentFrame();
  }
  return "";
}

async function frameUrlOfLocator(loc, timeout) {
  return await loc.evaluate((el) => {
    const l = el.ownerDocument.location;
    return l.protocol === "about:" ? (l.ancestorOrigins && l.ancestorOrigins.length ? l.ancestorOrigins[0] : "") : l.href;
  }, null, { timeout: timeout ?? 5000 });
}

function refuseTyping(ps) {
  OUTBOUND.typedRefused++;
  onCount("outbound: typing refused, the box is on a site off the posting's own");
  if (ps?.job) ps.job.held ??= "A box of the form is on a site that is not the employer's or its hiring system's (an embedded form from another site); nothing was typed into it.";
  const e = new Error("outbound: not typed: the box is on a site off the posting's own");
  e.outbound = true;
  return e;
}

/** Whether a frame address is on the chain for typing (an empty one, of a frame with no address of its own: its parent's). */
const typeable = (u, ps) => !ps?.job || !u || onChain(u, ps.job.chain);

/**
 * Playwright's typing, held: whatever lane types, through a locator, an
 * element, a frame, the page or the keyboard, the value is added to what
 * this process refuses to let off the chain, and a box in a frame off the
 * chain is not typed into. Installed once, on Playwright's own classes.
 */
async function patchTyping(context) {
  if (PATCHED) return;
  const page = await context.newPage();
  try {
    const Page = Object.getPrototypeOf(page);
    const Frame = Object.getPrototypeOf(page.mainFrame());
    const Locator = Object.getPrototypeOf(page.locator("html"));
    const handle = await page.$("html");
    const Handle = handle ? Object.getPrototypeOf(handle) : null;
    await handle?.dispose().catch(() => {});
    const Keyboard = Object.getPrototypeOf(page.keyboard);
    const note = (ps, value) => {
      for (const v of [].concat(value ?? [])) {
        if (typeof v === "string") { TYPED_KEYS.add(v); ps?.job?.needles.add(v); }
        else if (v && typeof v === "object" && typeof v.name === "string") { ps?.job?.needles.add(v.name.replace(/\.[a-z0-9]{2,5}$/i, "")); }
      }
      if (ps) { ps.typed = true; if (ps.job) ps.job.typed = true; }
    };
    const fileNames = (files) => [].concat(files ?? []).map((f) => (typeof f === "string" ? f.split(/[\\/]/).pop() : f?.name)).filter(Boolean).flatMap((n) => [n, n.replace(/\.[a-z0-9]{2,5}$/i, "")]);
    const wrap = (proto, name, where, valueAt = 0) => {
      const orig = proto?.[name];
      if (typeof orig !== "function" || orig.__outbound) return;
      const held = async function (...args) {
        const { ps, url } = await where(this, args);
        if (ps?.job && !typeable(url, ps)) throw refuseTyping(ps);
        const v = name === "setInputFiles" ? fileNames(args[valueAt]) : args[valueAt];
        note(ps, v);
        return await orig.apply(this, args);
      };
      held.__outbound = true;
      proto[name] = held;
    };
    const ofPage = (p) => (p ? PAGE.get(p) ?? null : null);
    const anyOff = (p, ps) => ps?.job && p.frames().some((f) => /^https?:/i.test(f.url()) && !onChain(f.url(), ps.job.chain));
    const locWhere = async (loc, args) => {
      const p = loc.page();
      const ps = ofPage(p);
      if (!ps?.job || !anyOff(p, ps)) return { ps, url: "" };
      const opts = args.find((a) => a && typeof a === "object" && !Array.isArray(a) && "timeout" in a);
      // Where the element cannot be found, the typing itself would fail the same way: said once, not waited for twice.
      const url = await frameUrlOfLocator(loc, opts?.timeout);
      return { ps, url };
    };
    const frameWhere = async (f) => ({ ps: ofPage(f.page()), url: framePageUrl(f) });
    const pageWhere = async (p, args) => {
      const ps = ofPage(p);
      if (!ps?.job || !anyOff(p, ps)) return { ps, url: "" };
      const sel = typeof args[0] === "string" ? args[0] : null;
      if (!sel) return { ps, url: p.url() };
      return locWhere(p.locator(sel).first(), args);
    };
    const handleWhere = async (h) => {
      const f = await h.ownerFrame().catch(() => null);
      return f ? frameWhere(f) : { ps: null, url: "" };
    };
    const keyWhere = async (kb) => {
      const p = KEYBOARD.get(kb);
      const ps = ofPage(p);
      if (!p || !ps?.job || !anyOff(p, ps)) return { ps, url: "" };
      // The frame that holds the focus.
      for (const f of p.frames()) {
        if (!(await f.evaluate(() => document.hasFocus() && !!document.activeElement && !/^(IFRAME|FRAME|BODY|HTML)$/.test(document.activeElement.tagName)).catch(() => false))) continue;
        return { ps, url: framePageUrl(f) };
      }
      return { ps, url: p.url() };
    };
    for (const n of ["fill", "type", "pressSequentially"]) wrap(Locator, n, locWhere, 0);
    wrap(Locator, "setInputFiles", locWhere, 0);
    for (const n of ["fill", "type"]) { wrap(Frame, n, (f, a) => frameWhere(f, a), 1); wrap(Page, n, pageWhere, 1); }
    wrap(Frame, "setInputFiles", (f, a) => frameWhere(f, a), 1);
    wrap(Page, "setInputFiles", pageWhere, 1);
    if (Handle) { for (const n of ["fill", "type"]) wrap(Handle, n, handleWhere, 0); wrap(Handle, "setInputFiles", handleWhere, 0); }
    for (const n of ["type", "insertText"]) wrap(Keyboard, n, keyWhere, 0);
    // The engine's own navigation (a posting's address, a link from the
    // person's mailbox) is the engine's choice, not the page's: let through
    // where it carries nothing of the person; nothing is typed there all the
    // same while it is off the chain.
    const goto = Page.goto;
    if (typeof goto === "function" && !goto.__outbound) {
      const held = async function (url, ...rest) {
        const ps = ofPage(this);
        if (ps) { try { ps.engineGoto = new URL(String(url)).href; } catch { ps.engineGoto = String(url); } }
        return await goto.call(this, url, ...rest);
      };
      held.__outbound = true;
      Page.goto = held;
    }
    PATCHED = true;
  } finally {
    await page.close().catch(() => {});
  }
}

/** Whether a text holds anything this process has typed (any posting's). */
export function typedIn(text) { return TYPED_KEYS.in(text); }

// ---------------------------------------------------------------------------
// The final press and the banner step
// ---------------------------------------------------------------------------

/**
 * Before the final press is asked of the gate: a reason not to press, or
 * null. The application stopped (it left the chain after typing); the top
 * page off the chain; or a form holding what was typed whose own address, or
 * a submit control's, is another site's.
 */
export async function beforePress(job) {
  // A test account presses Submit on a test site only, whatever else is known.
  if (FENCE.on) {
    const st0 = outboundState(job);
    const tops = st0 ? [...st0.pages].filter((p) => !p.isClosed()).map((p) => p.url()) : [];
    // No page of this window known (the reader's own window, held by agent.mjs guardContext): the posting's own address decides.
    if (!tops.length) tops.push(String(job?.apply_url || job?.url || ""));
    if (tops.some((t) => fenceRefuses(t, "press"))) return FENCE_WHY;
  }
  const st = outboundState(job);
  if (!st) return null;
  if (st.stop) return st.stop;
  for (const page of st.pages) {
    if (page.isClosed()) continue;
    const top = page.url();
    if (/^https?:/i.test(top) && !onChain(top, st.chain) && PAGE.get(page)?.typed) return "The form's page is on a site that is not the employer's or its hiring system's; Submit was not pressed.";
    for (const f of page.frames()) {
      const fu = framePageUrl(f);
      if (fu && !onChain(fu, st.chain)) continue;
      const targets = await f.evaluate(() => {
        const out = [];
        for (const form of document.forms) {
          const filled = [...form.elements].some((e) => /^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(hidden|checkbox|radio|submit|button|image|file|reset)$/i.test(e.type || "") && String(e.value || "").trim().length > 0);
          if (!filled) continue;
          out.push(form.action || location.href);
          for (const b of form.querySelectorAll("button, input[type=submit], input[type=image]")) if (b.hasAttribute("formaction")) out.push(b.formAction);
        }
        for (const b of document.querySelectorAll("button[form][formaction], input[form][formaction]")) out.push(b.formAction);
        return out.slice(0, 40);
      }).catch(() => []);
      if (targets.some((t) => /^https?:/i.test(t) && !onChain(t, st.chain))) return "The form would send what was typed to a site that is not the employer's or its hiring system's; Submit was not pressed.";
    }
  }
  return null;
}

/** Counted when beforePress held a press. */
export function heldPress(job, why) {
  OUTBOUND.pressesHeld++;
  onCount("outbound: final press held, the form would leave the posting's sites");
  const st = outboundState(job);
  if (st) st.held ??= why;
}

/**
 * Whether the banner step may press a control, from what the page says of
 * it: never one that could send a form holding fields (a form's own submit
 * button, whatever its words), never a link off the chain, and a bare word
 * that could mean "go on" (Continue, OK, Agree) only inside something drawn
 * over the page (a dialog, a fixed or sticky layer) or next to words about
 * cookies or privacy. Words that name cookies are a banner's wherever they are.
 */
export function bannerMayPress(c = {}, chain = null) {
  if (c.sendsForm) return false;
  if (c.href && chain && /^https?:/i.test(c.href) && !onChain(c.href, chain)) return false;
  const t = norm(c.text);
  if (/cookie|tracking|privacy/.test(t)) return true;
  return Boolean(c.overlay || c.aboutCookies);
}

/** What bannerMayPress reads of an element, in the page. */
export function bannerFacts(el) {
  const form = el.form || el.closest("form");
  const kind = (el.getAttribute("type") || "").toLowerCase();
  const submits = el.tagName === "BUTTON" ? kind === "" || kind === "submit" : el.tagName === "INPUT" ? kind === "submit" || kind === "image" : false;
  const fields = form ? [...form.elements].filter((e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/^(hidden|submit|button|image|reset)$/i.test(e.type || "")).length : 0;
  let overlay = false;
  let aboutCookies = false;
  for (let n = el, i = 0; n && n !== document.body && i < 12; n = n.parentElement, i++) {
    const role = (n.getAttribute && n.getAttribute("role")) || "";
    if (n.tagName === "DIALOG" || /dialog|alertdialog/.test(role) || n.getAttribute?.("aria-modal") === "true") overlay = true;
    const pos = getComputedStyle(n).position;
    if (pos === "fixed" || pos === "sticky") overlay = true;
    if (/cookie|consent|privacy|gdpr|tracking/i.test(`${n.id || ""} ${typeof n.className === "string" ? n.className : ""}`)) aboutCookies = true;
    if (i >= 2 && /\bcookies?\b|\bprivacy\b|\bconsent\b|\btracking\b/i.test((n.innerText || "").slice(0, 600))) { aboutCookies = true; break; }
  }
  return { sendsForm: Boolean(form && submits && fields > 0), href: el.tagName === "A" ? el.href : "", overlay, aboutCookies, text: (el.innerText || el.value || el.getAttribute("aria-label") || "").slice(0, 80) };
}

// ---------------------------------------------------------------------------
// The posting's ending
// ---------------------------------------------------------------------------

/**
 * The outcome as the outbound rules leave it: an application that stopped
 * (it left the chain after typing) and was not sent is parked for the person
 * with the reason; a held press or a refused box is said in the note.
 */
export function outboundOutcome(job, outcome, pressed = false) {
  const st = outboundState(job);
  if (!st || !outcome || outcome.status === "applied" || pressed) return outcome;
  // The person's details went to the employer's own site by a press that did
  // not go through the gate, and the posting would be tried again: it may be
  // with the employer, so it is not sent again from here (as after a press).
  if (st.ungatedSends && outcome.status === "needs_help" && RETRIED.has(String(outcome.help_reason ?? ""))) {
    onCount("outbound: posting not tried again, its details went to the employer's site by a press that was not the final Submit");
    return { ...outcome, help_reason: "unconfirmed", afterPress: `${outcome.status}/${outcome.help_reason}`, note: `The details were sent to the employer's own site by a press that was not the final Submit (a "Continue" that sends); it may be with the employer, so it is not sent again from here. Look for a receipt, or open it to finish by hand. ${String(outcome.note ?? "")}`.trim().slice(0, 300) };
  }
  if (st.stop) return { ...outcome, status: "needs_help", help_reason: "error", note: `${st.stop} ${String(outcome.note ?? "")}`.trim().slice(0, 300) };
  // A box refused or a link that left, on a posting parked anyway: said first in its note.
  if (st.held && outcome.status === "needs_help" && !String(outcome.note ?? "").startsWith(st.held)) return { ...outcome, note: `${st.held} ${String(outcome.note ?? "")}`.trim().slice(0, 300) };
  return outcome;
}

// The parked reasons a later round tries again.
const RETRIED = new Set(RETRYABLE_PARKED);

/** A posting's counts by kind, for its own record (true/false of the person's data only). */
/** A posting's requests off its own sites by host class, kind and verdict (counts only; hostClass). */
export function outboundHosts(job) { return { ...(outboundState(job)?.hosts ?? {}) }; }
export function outboundCounts(job) { return { ...(outboundState(job)?.by ?? {}) }; }

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

/**
 * For a test on this machine: names this process resolves (what Playwright
 * fetches for a hop, route.fetch, goes through Node's own resolver, not the
 * browser's rules). `map(host)` names an address, or null; every other name
 * is refused, so nothing a test asks for leaves the machine.
 */
export function resolveForTests(map) {
  // The names this machine answers for are the test-account hold's fixtures too (testfence.mjs).
  setFixtureResolver(map);
  const orig = dns.lookup;
  const at = (h) => { const a = map(String(h).toLowerCase()); return a ?? null; };
  dns.lookup = function (host, opts, cb) {
    if (typeof opts === "function") { cb = opts; opts = {}; }
    const a = at(host) ?? (/^(localhost|127\.\d+\.\d+\.\d+)$/.test(host) ? "127.0.0.1" : null);
    if (!a) { const e = new Error(`getaddrinfo ENOTFOUND ${host}`); e.code = "ENOTFOUND"; return process.nextTick(() => cb(e)); }
    if (opts?.all) return process.nextTick(() => cb(null, [{ address: a, family: 4 }]));
    return process.nextTick(() => cb(null, a, 4));
  };
  dns.promises.lookup = async (host, opts) => {
    const a = at(host) ?? (/^(localhost|127\.\d+\.\d+\.\d+)$/.test(host) ? "127.0.0.1" : null);
    if (!a) { const e = new Error(`getaddrinfo ENOTFOUND ${host}`); e.code = "ENOTFOUND"; throw e; }
    return opts?.all ? [{ address: a, family: 4 }] : { address: a, family: 4 };
  };
  return () => { dns.lookup = orig; };
}

/** The chain of the posting a page belongs to (null where none). */
export function pageChain(page) { return PAGE.get(page)?.job?.chain ?? null; }
