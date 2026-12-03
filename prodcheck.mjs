// prodcheck.mjs — read-only certification of the PUBLISHED site (applynow.lol) after Lovable publishes main.
//
// 1. The deployed release: /version.json on the live site against this checkout's public/version.json.
// 2. The live schema, as the owner's own signed-in session (status codes only, never row values): the Genesis tables
//    and columns answer; the service-role-only shared_intel refuses a signed-in user.
// 3. Every major route in a real browser at 375x812 and 1440x900: page errors, console errors, horizontal overflow and
//    whether the route rendered (not redirected to sign-in). Public pages are screenshotted in the clear; signed-in
//    pages show the owner's own data, so their screenshots are encrypted to a public key passed in (PRODCHECK_PUBKEY):
//    only the holder of the private key can read them. Nothing is clicked except the sign-in button: no Start, no
//    save, no send. Prints counts and pass/fail only.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { guardLogs } from "./quiet.mjs";

guardLogs();

const SITE = (process.env.PANEL_URL || "https://applynow.lol").replace(/\/$/, "");
const SB = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const EMAIL = process.env.APPLYPILOT_EMAIL || "";
const PASSWORD = process.env.APPLYPILOT_PASSWORD || "";
const OUT = process.env.PRODCHECK_OUT || "prodcheck-out";
const results = [];
const check = (name, ok, note = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? ` (${note})` : ""}`); };

// 1. Release
let local = null;
try { local = JSON.parse(readFileSync("public/version.json", "utf8")).release; } catch { /* none */ }
let live = null;
try {
  const r = await fetch(`${SITE}/version.json`, { headers: { "cache-control": "no-cache" } });
  live = r.ok ? (await r.json()).release : null;
  check("live site answers /version.json", r.ok, `status ${r.status}`);
} catch (e) { check("live site answers /version.json", false, String(e?.cause?.code || e.message).slice(0, 60)); }
console.log(`release: live ${live ?? "unknown"}; main ${local ?? "unknown"}`);
check("published release equals main's release marker", Boolean(live && local && live === local));

// 2. Schema as the owner's session (status codes only)
let token = null;
if (EMAIL && PASSWORD && SB && ANON) {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  token = r.ok ? (await r.json()).access_token : null;
  check("owner sign-in for read-only checks", Boolean(token), `status ${r.status}`);
} else console.log("no owner sign-in (not on main): schema and signed-in routes skipped");
const rest = async (path) => (await fetch(`${SB}/rest/v1/${path}`, { headers: { apikey: ANON, authorization: `Bearer ${token}`, prefer: "count=none" } })).status;
if (token) {
  for (const [label, path] of [
    ["member_setup table answers (migration 20261213140000)", "member_setup?select=user_id&limit=0"],
    ["support_reports table answers (migration 20261213140500)", "support_reports?select=id&limit=0"],
    ["profile.ai_workloads column answers (migration 20261213120000)", "profile?select=ai_workloads&limit=0"],
    ["profile.assess_never_show column answers (migration 20261213141500)", "profile?select=assess_never_show&limit=0"],
    ["user_keys.anthropic_key column exists (migration 20261213100000; value never read)", "user_keys?select=user_id&anthropic_key=is.null&limit=0"],
  ]) { const s = await rest(path); check(label, s === 200, `status ${s}`); }
  const si = await rest("shared_intel?select=kind&limit=1");
  check("shared_intel refuses a signed-in user (service role only)", si === 401 || si === 403 || si === 404, `status ${si}`);
}

// 3. Routes in a browser
const { chromium } = await import("playwright");
const browser = await chromium.launch();
mkdirSync(`${OUT}/public`, { recursive: true });
mkdirSync(`${OUT}/private`, { recursive: true });
const sizes = [["m", 375, 812], ["d", 1440, 900]];
async function visit(page, route, dir, tag) {
  const errs = [];
  const onErr = (e) => errs.push(String(e).slice(0, 120));
  const onCon = (m) => { if (m.type() === "error" && !/websocket|realtime|favicon/i.test(m.text())) errs.push(m.text().slice(0, 120)); };
  page.on("pageerror", onErr); page.on("console", onCon);
  const resp = await page.goto(`${SITE}${route}`, { waitUntil: "networkidle", timeout: 45000 }).catch((e) => ({ status: () => `nav ${e.message.slice(0, 40)}` }));
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => ({ path: location.pathname, over: document.documentElement.scrollWidth - window.innerWidth, h1: document.querySelectorAll("h1").length }));
  await page.screenshot({ path: `${dir}/${tag}.png`, fullPage: false });
  page.off("pageerror", onErr); page.off("console", onCon);
  return { status: resp?.status?.() ?? "?", errs, ...info };
}
for (const [s, w, h] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  for (const route of ["/", "/about", "/privacy"]) {
    const v = await visit(page, route, `${OUT}/public`, `${s}${route.replace(/\//g, "_") || "_root"}`);
    check(`public ${route} @${w}: renders, 0 errors, no sideways scroll`, v.errs.length === 0 && v.over <= 1, `status ${v.status}, errors ${v.errs.length}, overflow ${v.over}`);
  }
  if (token) {
    await page.goto(`${SITE}/`, { waitUntil: "networkidle" });
    await page.fill('input[type="email"]', EMAIL);
    await page.fill('input[type="password"]', PASSWORD);
    await Promise.all([page.waitForLoadState("networkidle"), page.click('button[type="submit"]')]);
    await page.waitForTimeout(3000);
    for (const route of ["/dashboard", "/applications", "/inbox", "/interviews", "/profile", "/settings", "/review", "/roles", "/about"]) {
      const v = await visit(page, route, `${OUT}/private`, `${s}${route.replace(/\//g, "_")}`);
      const rendered = v.path === route || (route === "/dashboard" && v.path === "/onboarding");
      check(`signed in ${route} @${w}: rendered, 0 errors, no sideways scroll`, rendered && v.errs.length === 0 && v.over <= 1, `landed ${v.path === route ? "on route" : `on ${v.path}`}, errors ${v.errs.length}, overflow ${v.over}${v.errs.length ? `; first: ${v.errs[0].replace(/[^A-Za-z :/._()-]/g, "#").slice(0, 90)}` : ""}`);
    }
  }
  if (token && process.env.PRODCHECK_SAVES === "1" && s === "d") await features(page);
  await ctx.close();
}
await browser.close();

// 4. Saving and the consumer features on the published site (PRODCHECK_SAVES=1, desktop only). The ONLY writes are
//    re-saves of answers the owner already gave on Questions (the already-selected option pressed again, the same value
//    sent): nothing the owner chose changes. No toggle, switch, Start, Resolve all or Continue is pressed. Prints counts.
async function features(page) {
  const fn = [];
  const onResp = (r) => { if (/_serverFn/.test(r.url()) && r.request().method() === "POST") fn.push(r.status()); };
  page.on("response", onResp);
  const text = async () => (await page.locator("main").innerText().catch(() => "")) || "";
  const go = async (route) => { await page.goto(`${SITE}${route}`, { waitUntil: "networkidle", timeout: 45000 }); await page.waitForTimeout(4000); };

  // Home: the badge and "Needs your attention (N)" are one number.
  await go("/dashboard");
  const homeN = Number(((await text()).match(/Needs your attention \((\d+)\)/) || [])[1] ?? NaN);
  const badge = await page.locator('a[href="/review"] [aria-label], a[href="/dashboard"] [aria-label]').first().innerText().catch(() => "");
  const badgeN = badge ? Number(badge.replace(/\D/g, "")) : 0;
  check("Home: Needs your attention shows a count", Number.isFinite(homeN), `count ${homeN}`);
  check("Home: navigation badge equals Needs your attention", Number.isFinite(homeN) && badgeN === homeN, `badge ${badgeN}, section ${homeN}`);

  // Questions: answer editors re-save the same value; nothing may say "Couldn't save".
  await go("/review");
  const qText = await text();
  check("Questions: page has its title and the Needs you section", /Needs you/.test(qText) && (await page.locator("h1").count()) > 0);
  check("Questions: Resolve all is offered or a pass is already running", (await page.getByRole("button", { name: /^Resolve all|^Starting/ }).count()) > 0 || /Resolve|sweep|pass/i.test(qText));
  check("Questions: Confirm these once present (employment history first-class)", /Confirm these once/i.test(qText));
  const before = fn.length;
  let clicked = 0;
  // The Confirmed section is collapsed by default: open it (UI only).
  await page.locator("#confirmed-information-section > summary").click().catch(() => {});
  await page.waitForTimeout(1500);
  // Confirmed answers open with "Edit" (UI only); inside, the already-chosen option is pressed again: the same value.
  for (let i = 0; i < 3; i++) {
    const edit = page.getByRole("button", { name: "Edit", exact: true }).first();
    if (!(await edit.count())) break;
    await edit.click().catch(() => {});
    await page.waitForTimeout(800);
    const row = edit.locator('xpath=ancestor::*[.//button[@aria-pressed="true"]][1]');
    const b = row.locator('button[aria-pressed="true"]').first();
    if ((await b.count()) && (await b.isEnabled().catch(() => false))) {
      await b.click().catch(() => {});
      clicked++;
      await page.waitForTimeout(3000);
    }
    const close = page.getByRole("button", { name: "Close", exact: true }).first();
    if (await close.count()) await close.click().catch(() => {});
    await page.waitForTimeout(500);
  }
  const saves = fn.slice(before);
  const after = await text();
  check("Questions: re-saving existing answers succeeds (no \"Couldn't save\")", clicked > 0 && !/Couldn.t save/i.test(after) && saves.every((x) => x < 400),
    `re-saved ${clicked}, server calls ${saves.length}, failed ${saves.filter((x) => x >= 400).length}`);

  // Onboarding renders for an existing member without an error (nothing pressed).
  await go("/onboarding");
  const oText = await text();
  check("Onboarding: renders, no error or \"Couldn't save\"", oText.length > 40 && !/Couldn.t save|Something went wrong/i.test(oText) && (await page.getByRole("button").count()) > 0);

  // Eligible Roles shows the catalog with reasons.
  await go("/roles");
  check("Eligible Roles: catalog renders", /role/i.test(await text()) && (await page.getByRole("button").count()) > 2);

  // Settings: "Never show me assessments" switch present and labelled (state read, never changed).
  await go("/settings?section=search");
  const sw = page.locator("#assess-never-show");
  const swOk = (await sw.count()) > 0;
  const lab = swOk ? await page.locator('label[for="assess-never-show"]').innerText().catch(() => "") : "";
  check("Settings: \"Never show me assessments\" switch present and labelled", swOk && lab.length > 5, `state ${swOk ? await sw.getAttribute("aria-checked") : "absent"}`);

  const all = fn.filter((x) => x >= 400).length;
  check("every server call during the feature pass succeeded", all === 0, `${fn.length} calls, ${all} failed`);
  page.off("response", onResp);
}

// Encrypt the signed-in screenshots (owner's own data) to the session's public key; publish only the ciphertext.
if (process.env.PRODCHECK_PUBKEY) {
  writeFileSync(`${OUT}/pub.pem`, process.env.PRODCHECK_PUBKEY.replace(/\\n/g, "\n"));
  execFileSync("tar", ["-czf", `${OUT}/private.tgz`, "-C", OUT, "private"]);
  execFileSync("openssl", ["rand", "-out", `${OUT}/k.bin`, "32"]);
  execFileSync("openssl", ["enc", "-aes-256-cbc", "-pbkdf2", "-salt", "-in", `${OUT}/private.tgz`, "-out", `${OUT}/private.tgz.enc`, "-pass", `file:${OUT}/k.bin`]);
  execFileSync("openssl", ["pkeyutl", "-encrypt", "-pubin", "-inkey", `${OUT}/pub.pem`, "-pkeyopt", "rsa_padding_mode:oaep", "-in", `${OUT}/k.bin`, "-out", `${OUT}/k.bin.enc`]);
  execFileSync("rm", ["-rf", `${OUT}/private`, `${OUT}/private.tgz`, `${OUT}/k.bin`]);
  console.log("signed-in screenshots: encrypted to the given public key");
} else {
  execFileSync("rm", ["-rf", `${OUT}/private`]);
  console.log("signed-in screenshots: not kept (no public key given)");
}
const failed = results.filter((r) => !r.ok).length;
console.log(`prodcheck: ${results.length - failed} of ${results.length} passed`);
process.exit(failed ? 1 : 0);
