/**
 * What left the browser after the final Submit was pressed, as evidence.
 *
 * A portal that answers Submit with its own human check (Ashby's reCAPTCHA
 * picture challenge, 30 Nov: 7 of 7 presses) leaves the page in a state
 * that says nothing of whether the application went. The posting is held
 * as sent and unconfirmed, never sent again (submitgate.mjs); this says,
 * in its note and the log, what left the browser after the press, so the
 * held postings can be settled on evidence later (attempts.mjs counts it).
 *
 * Requests a browser context makes are kept by kind and by the class of
 * host only (never an address, a query, a body or a header: this log is
 * public): the check's own traffic, fixed third-party telemetry, a page's
 * static parts, or "out" — anything else, which could carry an
 * application. Socket frames sent count as out; a page already open when
 * the watch began makes "nothing left" unknowable.
 */

// The human checks' own hosts. Their traffic is the check, never an
// application. Google's only under its /recaptcha/ path.
const CHECK_HOSTS = /(^|\.)(gstatic\.com|recaptcha\.net|hcaptcha\.com|challenges\.cloudflare\.com|captcha-delivery\.com|arkoselabs\.com|funcaptcha\.com)$/i;
const GOOGLE = /(^|\.)google\.com$/i;

// Telemetry that cannot take an application to an employer.
const TELEMETRY = /(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|doubleclick\.net|sentry\.io|sentry-cdn\.com|segment\.io|segment\.com|mixpanel\.com|amplitude\.com|heapanalytics\.com|heap\.io|fullstory\.com|hotjar\.com|hotjar\.io|browser-intake-datadoghq\.com|datadoghq-browser-agent\.com|nr-data\.net|newrelic\.com|clarity\.ms|bat\.bing\.com|px\.ads\.linkedin\.com|connect\.facebook\.net|cookielaw\.org|onetrust\.com|cookiebot\.com)$/i;

// Static parts of a page: they fetch, they carry nothing.
const STATIC = new Set(["image", "stylesheet", "font", "media", "script", "manifest", "texttrack", "imageset"]);

/** The class of one request, from its method, kind and address: "check", "telemetry", "static" or "out". */
export function requestClass({ method = "GET", type = "other", url = "", nav = false } = {}) {
  let host = "";
  let path = "";
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return /^(data|blob|about|chrome-extension):/.test(u.protocol) ? "static" : "out";
    host = u.hostname;
    path = u.pathname;
  } catch {
    return "out";
  }
  if (CHECK_HOSTS.test(host) || (GOOGLE.test(host) && path.startsWith("/recaptcha/"))) return "check";
  if (TELEMETRY.test(host)) return "telemetry";
  if (!nav && STATIC.has(String(type)) && /^(GET|HEAD)$/i.test(method)) return "static";
  return "out";
}

/**
 * Starts keeping the list for a context. Returns { since(t), stop() }:
 * since(t) is { out, check, telemetry, static, sockets, before } counted
 * from the time t (ms) on, `before` the pages already open (and not blank)
 * when the watch began, whose sockets opened earlier it cannot see; stop()
 * lets go of the context and its pages.
 */
export function watchLeaving(context) {
  const seen = [];
  const sockets = [];
  const pages = new Set();
  let stopped = false;
  const before = context.pages().filter((p) => { try { return !/^about:blank/.test(p.url()); } catch { return true; } }).length;
  const onRequest = (r) => {
    if (stopped) return;
    try {
      seen.push({
        t: Date.now(),
        c: requestClass({ method: r.method(), type: r.resourceType(), url: r.url(), nav: r.isNavigationRequest() }),
      });
    } catch {
      seen.push({ t: Date.now(), c: "out" });
    }
  };
  const onSocket = (ws) => {
    let c = "out";
    try { c = requestClass({ url: ws.url().replace(/^ws/, "http") }); } catch { /* out */ }
    ws.on("framesent", () => { if (!stopped) sockets.push({ t: Date.now(), c }); });
  };
  const onPage = (p) => { pages.add(p); p.on("websocket", onSocket); };
  context.on("request", onRequest);
  context.on("page", onPage);
  for (const p of context.pages()) onPage(p);
  return {
    since(t) {
      const from = Number(t) || 0;
      const out = { out: 0, check: 0, telemetry: 0, static: 0, sockets: 0, before };
      for (const s of seen) if (s.t >= from) out[s.c] = (out[s.c] ?? 0) + 1;
      for (const s of sockets) if (s.t >= from && s.c !== "check" && s.c !== "telemetry") out.sockets++;
      return out;
    },
    stop() {
      stopped = true;
      context.off?.("request", onRequest);
      context.off?.("page", onPage);
      for (const p of pages) p.off?.("websocket", onSocket);
      pages.clear();
    },
  };
}

/**
 * Whether nothing that could carry an application left after the press:
 * no request out, no socket frame, and no page open before the watch began
 * (a socket it holds could not be seen).
 */
export function nothingLeft(counts) {
  return Boolean(counts) && counts.out === 0 && counts.sockets === 0 && !(counts.before > 0);
}
