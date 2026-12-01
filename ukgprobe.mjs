// UKG Pro Recruiting's candidate account flow, by shape (research, read-only).
//
// The owner's decision 5: "Investigate supported UKG account creation and
// authentication workflows. Enable only after security and functionality
// certification." This looks at what a visitor is shown, and nothing more:
// a few UKG postings are opened in a browser, their "Sign In" followed as a
// link, and the sign-in, sign-up and reset pages it leads to read by shape —
// boxes by kind, buttons by their words (an employer's or person's words
// never printed), the identity service's own public configuration, and any
// human check loaded (reCAPTCHA, hCaptcha, Turnstile, Arkose, Friendly
// Captcha, Auth0's own). Nothing is typed, no account is made, no sign-in is
// sent, no third party's or single-sign-on button is pressed.
//
// Logs: counts and shapes only; employers as employer-xxxxx.

import { guardLogs, hideNames } from "./quiet.mjs";
guardLogs();

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const EACH = Math.max(1, Math.min(5, Number(process.env.UKGPROBE_EACH || 3)));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export const CHECKS = /recaptcha|hcaptcha|turnstile|arkoselabs|funcaptcha|friendlycaptcha|frc-captcha|datadome|perimeterx|px-captcha|auth0-v2|captcha/i;
// Button words printed as they are; anything else is "other".
export const WORDS = /^(sign in|log in|sign up|create (an )?account|continue|continue with (google|linkedin|microsoft|apple|facebook)|sign in with (google|linkedin|microsoft|apple|facebook)|apply|apply now|apply with linkedin|apply with indeed|create or reset your password|forgot (your )?password\??|reset password|back|search|next|submit|verify|resend( code| email)?|send( code| email)?|log out|sign out)$/i;

/** A page's shape from a list of its boxes and buttons. */
export function boxShape(inputs, buttons) {
  const kinds = {};
  for (const i of inputs) kinds[i] = (kinds[i] ?? 0) + 1;
  return { inputs: kinds, buttons: [...new Set(buttons.map((b) => (WORDS.test(b) ? b.toLowerCase() : "other")))].slice(0, 16) };
}

/** Which identity service a sign-in page is, by its markers: "auth0", "ukg", or "unknown". */
export function identityKind(url, html) {
  const u = String(url ?? "");
  const h = String(html ?? "");
  if (/auth0\.com|cdn\.auth0|__auth0|ulp-|universal-login|\/u\/login|\/u\/signup/i.test(`${u} ${h.slice(0, 200_000)}`)) return "auth0";
  if (/ultipro|ukg/i.test(u)) return "ukg";
  return "unknown";
}

if (process.env.UKGPROBE_IMPORT_ONLY !== "1") {
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) { console.error("Missing sign-in settings."); process.exit(1); }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}` };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?ats=eq.ukg&select=company,url,apply_url&limit=60`, { headers });
  const jobs = await res.json().catch(() => []);
  if (!Array.isArray(jobs)) console.log(`ukgprobe: the postings could not be read (${res.status})`);
  const rows = Array.isArray(jobs) ? [...jobs] : [];
  // Boards the resolver named, by their way in, where no posting is on file.
  const named = await (await fetch(`${SUPABASE_URL}/rest/v1/company_candidates?note=ilike.*runs%20on%20ukg*&select=name,note,resolved_url&limit=200`, { headers })).json().catch(() => []);
  for (const r of Array.isArray(named) ? named : []) {
    const way = String(r.note ?? "").match(/way in (https?:\/\/\S+)/i)?.[1] ?? r.resolved_url;
    if (way && /\/JobBoard\//i.test(way)) rows.push({ company: r.name, url: way.replace(/[;,]$/, "") });
  }
  hideNames(rows.map((r) => r.company));
  // One posting per board.
  const boards = new Map();
  for (const r of rows) {
    const u = r.apply_url || r.url;
    const m = String(u).match(/https?:\/\/([^/]+)\/([^/]+)\/JobBoard\/([^/?#]+)/i);
    if (m && !boards.has(`${m[1]}/${m[2]}`)) boards.set(`${m[1]}/${m[2]}`, u);
  }
  console.log(`ukgprobe: ${rows.length} UKG posting(s) on file, ${boards.size} board(s); looking at up to ${EACH}`);
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const context = await browser.newContext({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", locale: "en-US" });
  // Nothing leaves the browser but page loads: no form is ever sent.
  await context.route("**/*", (route) => (route.request().method() === "GET" ? route.continue() : route.abort()));
  const loginHosts = new Set();
  const read = async (page) => {
    let inputs = [];
    let buttons = [];
    let checks = new Set();
    let text = "";
    const where = [];
    for (const f of page.frames()) {
      if (CHECKS.test(f.url())) checks.add(f.url().match(CHECKS)[0].toLowerCase());
      const one = await f.evaluate(() => {
        const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
        const CHK = /recaptcha|hcaptcha|turnstile|arkoselabs|funcaptcha|friendlycaptcha|frc-captcha|captcha/i;
        // Where the marks come from: a widget drawn on the page, a box to type a challenge into, a script's address, or only code text.
        const where = {
          widgetShown: [...document.querySelectorAll("iframe")].filter((x) => CHK.test(x.src) && on(x)).length + [...document.querySelectorAll("[class*=captcha i], [id*=captcha i], [data-sitekey], [data-captcha-provider], [data-captcha-sitekey]")].filter(on).length,
          widgetHidden: [...document.querySelectorAll("[class*=captcha i], [id*=captcha i], [data-sitekey], [data-captcha-provider], [data-captcha-sitekey]")].filter((x) => !on(x)).length,
          challengeBox: [...document.querySelectorAll("input[name*=captcha i], input[id*=captcha i]")].length,
          scriptSrc: [...document.scripts].filter((x) => CHK.test(x.src)).length,
          inlineCode: [...document.scripts].filter((x) => !x.src && CHK.test(x.textContent ?? "")).length,
        };
        return {
          where,
          inputs: [...document.querySelectorAll("input")].filter(on).filter((i) => i.type !== "hidden").map((i) => `${i.type}:${(i.name || i.id || "").replace(/[^a-z_-]/gi, "").slice(0, 16)}`),
          buttons: [...document.querySelectorAll("button, a, input[type=submit], [role=button]")].filter(on).map((b) => (b.innerText || b.value || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim()).filter((t) => t && t.length < 50),
          scripts: [...document.scripts].map((s) => `${s.src} ${s.src ? "" : (s.textContent ?? "").slice(0, 20000)}`).join(" "),
          html: document.documentElement.outerHTML.slice(0, 300000),
          text: (document.body?.innerText ?? "").slice(0, 6000),
        };
      }).catch(() => null);
      if (!one) continue;
      where.push(one.where);
      inputs = inputs.concat(one.inputs);
      buttons = buttons.concat(one.buttons);
      text += ` ${one.text}`;
      for (const m of `${one.scripts} ${one.html}`.matchAll(new RegExp(CHECKS.source, "gi"))) checks.add(m[0].toLowerCase());
    }
    const sum = {};
    for (const w of where) for (const [k, v] of Object.entries(w)) sum[k] = (sum[k] ?? 0) + v;
    return { shape: boxShape(inputs, buttons), checks: [...checks], text: text.toLowerCase(), where: sum };
  };
  const words = (t) => ({
    passwordRule: (t.match(/(at least \d+ characters|\d+ characters|lower case|upper case|special character|numbers? \(0-9\))/g) ?? []).slice(0, 6),
    verify: /verify your email|verification (code|email|link)|we('ve| have) sent|check your (email|inbox)|confirm your email|one-time code|enter the code/.test(t),
    terms: /terms|privacy/.test(t),
  });
  for (const u of [...boards.values()].slice(0, EACH)) {
    const page = await context.newPage();
    try {
      await page.goto(u, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
      await pause(6000);
      const post = await read(page);
      console.log(`  posting: ${JSON.stringify(post.shape)} checks ${JSON.stringify(post.checks)} from ${JSON.stringify(post.where)}`);
      // "Sign In" followed as a link: the page it leads to is read, nothing typed.
      let clicked = false;
      for (const f of page.frames()) {
        const b = f.getByText(/^\s*sign in\s*$/i).first();
        if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 6000 }).catch(() => {}); clicked = true; break; }
      }
      await pause(7000);
      const loginUrl = page.frames().map((f) => f.url()).find((x) => /\/u\/login|\/login|authorize|signin/i.test(x)) ?? page.url();
      let host = "";
      try { host = new URL(loginUrl).hostname; } catch { /* none */ }
      if (host) loginHosts.add(host);
      const login = await read(page);
      const html = await page.content().catch(() => "");
      console.log(`  sign-in (${clicked ? "followed" : "no Sign In shown"}): identity ${identityKind(loginUrl, html)}, on the board's host ${host === new URL(u).hostname ? "yes" : "no"}, path ${(() => { try { return new URL(loginUrl).pathname.split("/").filter(Boolean).map((x) => (x.length > 20 ? "#" : x)).slice(0, 3).join("/"); } catch { return ""; } })()}; ${JSON.stringify(login.shape)} checks ${JSON.stringify(login.checks)} from ${JSON.stringify(login.where)} ${JSON.stringify(words(login.text))}`);
      if (host && identityKind(loginUrl, html) === "auth0") {
        const oc = await fetch(`https://${host}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
        const j = oc && oc.ok ? await oc.json().catch(() => null) : null;
        console.log(`    the identity service's public configuration: ${j ? `issuer on the same host ${j.issuer?.includes(host) ? "yes" : "no"}, grant types ${JSON.stringify((j.grant_types_supported ?? []).slice(0, 6))}` : `not read (${oc?.status ?? 0})`}`);
      }
      // Its sign-up and reset pages: links followed, read, nothing typed.
      for (const [name, re] of [["sign-up", /^\s*sign up\s*$/i], ["reset", /create or reset your password|forgot (your )?password/i]]) {
        let link = null;
        for (const f of page.frames()) {
          const a = f.locator("a").filter({ hasText: re }).first();
          if (await a.isVisible().catch(() => false)) { link = await a.getAttribute("href").catch(() => null); if (link) link = new URL(link, f.url()).toString(); break; }
        }
        if (!link) { console.log(`    ${name}: no link shown`); continue; }
        const p2 = await context.newPage();
        await p2.goto(link, { waitUntil: "domcontentloaded", timeout: 40_000 }).catch(() => {});
        await pause(5000);
        const s = await read(p2);
        console.log(`    ${name}: ${JSON.stringify(s.shape)} checks ${JSON.stringify(s.checks)} from ${JSON.stringify(s.where)} ${JSON.stringify(words(s.text))}`);
        await p2.close().catch(() => {});
        await pause(2000);
      }
    } catch (e) { console.log(`  not read (${String(e?.message ?? e).slice(0, 50)})`); }
    await page.close().catch(() => {});
    await pause(3000);
  }
  console.log(`ukgprobe: distinct sign-in hosts across the boards looked at: ${loginHosts.size}`);
  await browser.close().catch(() => {});
  console.log("ukgprobe: done (read-only; nothing typed, no account made, no sign-in sent)");
}
