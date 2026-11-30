// The real panel (vite dev of this repo, pointed at the local gateway) driven
// with Playwright as a mock candidate and as the owner: each screen's visible
// text and any error shown, recorded with its time, plus a screenshot. For
// measuring what an ordinary person sees; nothing here is real.
//
//   PANEL_URL=http://127.0.0.1:56816 OUT_DIR=... node loadtest/e2e/panel.mjs
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const PANEL = process.env.PANEL_URL || "http://127.0.0.1:56816";
const OUT = process.env.OUT_DIR || "/tmp";
const who = [
  { name: "central-nj", email: "person2@example.test", password: "synthetic-2", pages: ["/dashboard", "/jobs", "/inbox", "/review", "/answers", "/settings"] },
  { name: "owner", email: "person1@example.test", password: "synthetic-1", pages: ["/admin"] },
];
const results = [];
const browser = await chromium.launch({ headless: true });
for (const w of who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 160)); });
  const t0 = Date.now();
  await page.goto(`${PANEL}/`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForSelector('input[type="email"]', { timeout: 120000 });
  await page.fill('input[type="email"]', w.email);
  await page.fill('input[type="password"]', w.password);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(4000);
  results.push({ who: w.name, step: "sign in", seconds: (Date.now() - t0) / 1000, url: page.url().replace(PANEL, ""), text: (await page.innerText("body").catch(() => "")).replace(/\s+/g, " ").slice(0, 900), errors: errors.splice(0) });
  await page.screenshot({ path: path.join(OUT, `panel-${w.name}-signin.png`) }).catch(() => {});
  for (const p of w.pages) {
    const t1 = Date.now();
    await page.goto(`${PANEL}${p}`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(5000);
    results.push({ who: w.name, step: p, seconds: (Date.now() - t1) / 1000, url: page.url().replace(PANEL, ""), text: (await page.innerText("body").catch(() => "")).replace(/\s+/g, " ").slice(0, 1500), errors: errors.splice(0) });
    await page.screenshot({ path: path.join(OUT, `panel-${w.name}-${p.slice(1)}.png`), fullPage: true }).catch(() => {});
  }
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, "panel.json"), JSON.stringify(results, null, 2));
for (const r of results) console.log(`${r.who} ${r.step} ${r.seconds}s ${r.url} errors=${r.errors.length}`);
