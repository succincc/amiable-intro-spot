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
      check(`signed in ${route} @${w}: rendered, 0 errors, no sideways scroll`, rendered && v.errs.length === 0 && v.over <= 1, `landed ${v.path === route ? "on route" : `on ${v.path}`}, errors ${v.errs.length}, overflow ${v.over}`);
    }
  }
  await ctx.close();
}
await browser.close();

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
