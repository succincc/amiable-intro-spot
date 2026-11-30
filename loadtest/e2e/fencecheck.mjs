// The test-account hold in a real browser (testfence.mjs through
// outbound.mjs): a posting on a host that is not a fixture (127.0.0.2 here:
// a local server, so nothing real is ever reached) loads for a real
// account's round and is refused for a test account's; the fixture portal
// (127.0.0.1) loads for both; a well-known hiring system's address is
// refused for a test account before any request leaves; Submit is held.
// Prints one JSON line of outcomes. Each mode runs in its own process,
// because the hold is one-way.
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PORTAL = process.env.PORTAL_URL || "http://127.0.0.1:56813";
const ALT_PORT = Number(process.env.FENCE_ALT_PORT || 56815);

async function once(mode) {
  const tf = await import("../../testfence.mjs");
  if (mode === "test") tf.holdToFixtures(tf.fenceFor({ env: { AP_TEST_ACCOUNT: "1" } }));
  const { protectContext, beforePress } = await import("../../outbound.mjs");
  const { chromium } = await import("playwright");
  const alt = http.createServer((_q, r) => r.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Other site</title><form><input name=x><button>Submit application</button></form>"));
  await new Promise((r) => alt.listen(ALT_PORT, "127.0.0.2", r));
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const guard = await protectContext(context);
  const page = await context.newPage();
  const go = async (url) => {
    const job = { id: `fence:${url}`, url, apply_url: url };
    guard.begin(job, { first_name: "Avery", last_name: "Quillfeather", email: "person2@example.test", phone: "5550100102" }, {});
    const r = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 8000 }).then((x) => (x ? `loaded ${x.status()}` : "loaded"), (e) => (/ERR_BLOCKED_BY_CLIENT|ERR_FAILED|aborted/i.test(String(e)) ? "refused" : `error ${String(e.message).slice(0, 60)}`));
    const press = await beforePress(job).catch((e) => `threw ${e.message}`);
    guard.end(job);
    return { open: r, press: press ? "held" : "allowed" };
  };
  const out = {
    mode,
    fixturePortal: await go(`${PORTAL}/apply/1000`),
    otherLocalHost: await go(`http://127.0.0.2:${ALT_PORT}/apply/1`),
    knownHiringSystem: mode === "test" ? await go("https://boards.greenhouse.io/example/jobs/1") : "not opened (real account: never sent to a real employer from a test)",
    refusedCount: tf.FENCE.refused,
  };
  await browser.close();
  alt.close();
  return out;
}

if (process.argv[2]) {
  console.log(JSON.stringify(await once(process.argv[2])));
  process.exit(0);
}
const run = (m) => {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), m], { encoding: "utf8", env: { ...process.env, AP_TEST_ACCOUNT: "", APPLYPILOT_EMAIL: "" } });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout).slice(-300));
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
};
const real = run("real");
const test = run("test");
const pass =
  real.fixturePortal.open.startsWith("loaded") && real.otherLocalHost.open.startsWith("loaded") &&
  test.fixturePortal.open.startsWith("loaded") && test.otherLocalHost.open === "refused" && test.otherLocalHost.press === "held" &&
  test.knownHiringSystem.open === "refused" && test.knownHiringSystem.press === "held";
console.log(JSON.stringify({ pass, real, test }));
process.exit(pass ? 0 : 1);
