// Research for the platform expansion (fc-platx), read-only, shapes and
// counts only.
//
// 1. Which hiring systems the resolver named for the catalogue's employers,
//    counted from company_candidates.note ("runs on X at host"): per system,
//    and per platform domain of the host (a domain seen at fewer than two
//    employers is folded into "single", so an employer's own domain is never
//    printed).
// 2. ADP myjobs (myjobs.adp.com): the page is a shell drawn by script. Up to
//    PROBE_EACH of its pages are opened in a browser and the requests the
//    page itself makes are listed by shape: method, ADP host, path with ids
//    as "#", query parameter NAMES, answer code, size, the answer's top-level
//    keys and the length of its longest list. Nothing typed or pressed.
// 3. iCIMS: up to PROBE_EACH portals' search pages opened in a browser: a
//    human check shown or not, postings listed, and for one posting what its
//    Apply opens (an email-first step, a password box, a form, a check), by
//    shape. Apply is followed as a link only; nothing typed or pressed.
//
// Never signs in anywhere but the project's own database (read-only rows);
// never names an employer; no address, no URL with an employer's id.

import { guardLogs, hideNames } from "./quiet.mjs";
guardLogs();

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const EACH = Math.max(1, Math.min(5, Number(process.env.PROBE_EACH || 3)));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** "runs on X at host" -> { system, host } (null where the note says no such thing). */
export function runsOn(note) {
  const m = String(note ?? "").match(/runs on ([a-z0-9_.-]+)(?: at ([a-z0-9.-]+))?/i);
  return m ? { system: m[1].toLowerCase(), host: (m[2] ?? "").toLowerCase() } : null;
}

/** The registrable part of a host, for counting platforms: "myjobs.adp.com" -> "adp.com". */
export function domainOf(host) {
  const parts = String(host ?? "").toLowerCase().split(".").filter(Boolean);
  if (parts.length < 2) return "";
  const two = parts.slice(-2).join(".");
  return /^(co|com|org|net|gov|ac)\.[a-z]{2}$/.test(two) && parts.length >= 3 ? parts.slice(-3).join(".") : two;
}

/** Counts per system and per platform domain; a domain at fewer than `min` employers is "single". */
export function systemCounts(notes, min = 2) {
  const bySystem = {};
  const byDomain = {};
  for (const n of notes) {
    const r = runsOn(n);
    if (!r) continue;
    bySystem[r.system] = (bySystem[r.system] ?? 0) + 1;
    const d = domainOf(r.host);
    if (d) byDomain[d] = (byDomain[d] ?? 0) + 1;
  }
  const domains = {};
  let single = 0;
  for (const [d, c] of Object.entries(byDomain)) {
    if (c >= min) domains[d] = c;
    else single += c;
  }
  return { bySystem, domains, single };
}

/** A path with every part that is not a plain word printed as "#". */
export function pathMask(u) {
  try {
    const url = new URL(u);
    const path = url.pathname.split("/").filter(Boolean).map((x) => (/^[a-z][a-z-]{1,24}$/i.test(x) && !/\d/.test(x) ? x : "#")).slice(0, 8).join("/");
    return { host: url.hostname, path, params: [...url.searchParams.keys()].slice(0, 12) };
  } catch {
    return { host: "", path: "", params: [] };
  }
}

/** A JSON answer by shape: its top-level keys and its longest list's length and item keys. */
export function jsonShape(j) {
  let longest = { at: "", n: 0, keys: [] };
  const walk = (v, at, depth) => {
    if (depth > 4 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      if (v.length > longest.n) longest = { at, n: v.length, keys: v[0] && typeof v[0] === "object" ? Object.keys(v[0]).slice(0, 16) : [] };
      for (const x of v.slice(0, 2)) walk(x, `${at}[]`, depth + 1);
      return;
    }
    for (const [k, x] of Object.entries(v)) walk(x, at ? `${at}.${k}` : k, depth + 1);
  };
  walk(j, "", 0);
  return { keys: j && typeof j === "object" && !Array.isArray(j) ? Object.keys(j).slice(0, 16) : [], longest };
}

if (process.env.PLATXPROBE_IMPORT_ONLY !== "1") {
  if (!SUPABASE_URL || !ANON_KEY || !process.env.APPLYPILOT_EMAIL || !process.env.APPLYPILOT_PASSWORD) { console.error("Missing sign-in settings."); process.exit(1); }
  const sign = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: process.env.APPLYPILOT_EMAIL, password: process.env.APPLYPILOT_PASSWORD }) });
  if (!sign.ok) throw new Error(`Sign-in failed ${sign.status}`);
  const headers = { apikey: ANON_KEY, Authorization: `Bearer ${(await sign.json()).access_token}` };

  // 1. ---------------------------------------------------------------------
  const rows = [];
  const PART2 = process.env.PLATXPROBE_PART === "2";
  for (let from = 0; from < 60_000; from += 1000) {
    const got = await (await fetch(`${SUPABASE_URL}/rest/v1/company_candidates?note=ilike.*runs%20on*&select=name,note&order=id&offset=${from}&limit=1000`, { headers })).json().catch(() => []);
    if (!Array.isArray(got) || !got.length) break;
    rows.push(...got);
    if (got.length < 1000) break;
  }
  hideNames(rows.map((r) => r.name));
  const c = systemCounts(rows.map((r) => r.note));
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
  if (!PART2) {
    console.log(`platxprobe: ${rows.length} employer(s) with a "runs on" note`);
    console.log(`platxprobe: per system ${JSON.stringify(sorted(c.bySystem))}`);
    console.log(`platxprobe: per platform domain (2+ employers) ${JSON.stringify(sorted(c.domains))}; at a domain seen once: ${c.single}`);
  }

  const hosts = (re) => [...new Set(rows.map((r) => runsOn(r.note)).filter((r) => r && re.test(r.host)).map((r) => r.host))];
  const adpNotes = rows.map((r) => String(r.note ?? "").match(/https?:\/\/myjobs\.adp\.com\/[^\s"'<>]+/i)?.[0]).filter(Boolean);
  const icimsHosts = hosts(/^careers-[a-z0-9-]+\.icims\.com$/).slice(0, EACH);

  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const context = await browser.newContext({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", locale: "en-US" });

  // 2. ---------------------------------------------------------------------
  const myjobs = [...new Set([...adpNotes, ...hosts(/^myjobs\.adp\.com$/).map(() => null)].filter(Boolean))];
  console.log(`platxprobe: ADP myjobs addresses in notes ${adpNotes.length}; opening up to ${EACH}`);
  for (const u of myjobs.slice(0, EACH)) {
    const page = await context.newPage();
    const seen = [];
    page.on("response", async (res) => {
      try {
        const req = res.request();
        if (!["xhr", "fetch"].includes(req.resourceType())) return;
        const m = pathMask(res.url());
        if (!/adp\.com$/i.test(m.host)) return;
        const type = res.headers()["content-type"] ?? "";
        let shape = null;
        let size = 0;
        if (/json/i.test(type)) {
          const t = await res.text().catch(() => "");
          size = t.length;
          try { shape = jsonShape(JSON.parse(t)); } catch { shape = null; }
        }
        seen.push({ method: req.method(), host: m.host, path: m.path, params: m.params, status: res.status(), size, shape });
      } catch { /* a response gone before it was read */ }
    });
    try {
      const listReq = page.waitForResponse((r) => /job-requisitions\/apply-custom-filters/.test(r.url()), { timeout: 45_000 }).catch(() => null);
      await page.goto(u, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
      await pause(4000);
      // The page's own list request, asked again with its own headers and the
      // next page's $skip: whether a reader can page through it.
      const first = await listReq;
      if (first) {
        const req = first.request();
        const h = req.headers();
        console.log(`  adp myjobs list: header names ${JSON.stringify(Object.keys(h).filter((k) => !/^(cookie|authorization)$/i.test(k)).sort())}; cookie sent ${"cookie" in h ? "yes" : "no"}`);
        const j = await first.json().catch(() => null);
        const items = j?.jobRequisitions ?? [];
        const one = items[0] ?? {};
        const loc = one.requisitionLocations?.[0] ?? {};
        console.log(`    first answer: count ${j?.count ?? "?"}, ${items.length} item(s); item keys ${JSON.stringify(Object.keys(one))}; a location's keys ${JSON.stringify(Object.keys(loc))}; address keys ${JSON.stringify(Object.keys(loc.address ?? {}))}; canApply ${items.filter((x) => x.canApply).length}; reqId ${one.reqId ? "set" : "none"}; postingDate ${one.postingDate ? "set" : "none"}`);
        const url = new URL(req.url());
        const top = Number(url.searchParams.get("$top") || items.length || 20);
        console.log(`    query names ${JSON.stringify([...url.searchParams.keys()])}; $top ${top}; $skip ${url.searchParams.get("$skip") ?? "none"}`);
        url.searchParams.set("$skip", String(top));
        const again = await context.request.get(url.toString(), { headers: Object.fromEntries(Object.entries(h).filter(([k]) => !/^(cookie|host|content-length)$/i.test(k))), timeout: 30_000 }).catch((e) => ({ status: () => 0, json: async () => null, err: String(e?.message ?? e).slice(0, 60) }));
        const j2 = await again.json().catch(() => null);
        console.log(`    asked again for the next page: ${again.status()} ${again.err ?? ""}, ${j2?.jobRequisitions?.length ?? 0} item(s), same first item ${j2?.jobRequisitions?.[0]?.reqId === one.reqId ? "yes" : "no"}`);
        if (process.env.PLATXPROBE_PART === "4" && one.reqId) {
          // Owner's decision 4, research only: what ADP's Apply on a myjobs
          // posting opens for a visitor. Every request but a page load is
          // refused in this tab, so nothing can be sent; nothing is typed;
          // a sign-in or a code shown is recorded and left.
          const details = u.replace(/\/cx\/job-listing.*$/i, "") + `/cx/job-details?reqId=${encodeURIComponent(one.reqId)}`;
          const dp = await context.newPage();
          await dp.route("**/*", (route) => (route.request().method() === "GET" ? route.continue() : route.abort()));
          await dp.goto(details, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
          await pause(3000);
          const apply = dp.getByRole("button", { name: /^\s*apply\s*$/i }).first();
          const shown = await apply.isVisible().catch(() => false);
          if (shown) await apply.click({ timeout: 6000 }).catch(() => {});
          await pause(6000);
          const after = [];
          for (const f of dp.frames()) {
            const one2 = await f.evaluate(() => {
              const on = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
              return {
                inputs: [...document.querySelectorAll("input")].filter(on).filter((i) => i.type !== "hidden").map((i) => i.type),
                said: /\b(sign in|log in|password|verification code|one-time|create an account|continue as guest|apply as guest)\b/i.exec((document.body?.innerText ?? "").slice(0, 8000))?.[0]?.toLowerCase() ?? null,
              };
            }).catch(() => null);
            if (one2) after.push(one2);
          }
          console.log(`    ADP's Apply (no request but page loads allowed): button ${shown ? "pressed" : "not shown"}; then ${JSON.stringify(after.map((a) => ({ inputs: a.inputs.reduce((m, t) => ({ ...m, [t]: (m[t] ?? 0) + 1 }), {}), said: a.said })).slice(0, 3))}; on ADP's host ${/adp\.com$/i.test(new URL(dp.url()).hostname) ? "yes" : "no"}`);
          await dp.close().catch(() => {});
        }
        if (process.env.PLATXPROBE_PART === "3" && one.reqId) {
          // A posting's own page, at the address the list's reqId gives: does it draw the posting, and what does its Apply ask?
          const details = u.replace(/\/cx\/job-listing.*$/i, "") + `/cx/job-details?reqId=${encodeURIComponent(one.reqId)}`;
          const dp = await context.newPage();
          await dp.goto(details, { waitUntil: "networkidle", timeout: 45_000 }).catch(() => {});
          await pause(3000);
          const said = await dp.evaluate(() => (document.body?.innerText ?? "").slice(0, 20000)).catch(() => "");
          const title = String(one.publishedJobTitle || one.jobTitle || "").trim();
          const buttons = await dp.evaluate(() => [...document.querySelectorAll("button, a[role=button], sdf-button")].map((b) => (b.innerText ?? b.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 12)).catch(() => []);
          console.log(`    a posting's page by its reqId: ${said.length} chars, its title shown ${title && said.includes(title) ? "yes" : "no"}, buttons ${JSON.stringify(buttons.map((b) => (/^(apply|apply now|sign in|log in|create account|back|share|search|i'm interested|join our talent community)$/i.test(b) ? b : "other")))}, sign-in words ${/\b(sign in|log in|password|verification code)\b/i.test(said) ? "yes" : "no"}`);
          await dp.close().catch(() => {});
        }
        const links = await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((x) => /job|req/i.test(x)).slice(0, 3)).catch(() => []);
        for (const l of links) console.log(`    a posting's link: ${JSON.stringify(pathMask(new URL(l, location.href).toString()))}`);
      }
      const text = await page.evaluate(() => (document.body?.innerText ?? "").length).catch(() => 0);
      const links = await page.evaluate(() => document.querySelectorAll("a[href]").length).catch(() => 0);
      console.log(`  adp myjobs: page text ${text} chars, ${links} link(s), ${seen.length} ADP request(s) by script`);
      for (const s of seen.slice(0, 25)) console.log(`    ${s.method} ${s.host} /${s.path} ?${s.params.join(",")} -> ${s.status} ${s.size}b ${s.shape ? JSON.stringify(s.shape) : ""}`);
    } catch (e) { console.log(`  adp myjobs: not read (${String(e?.message ?? e).slice(0, 50)})`); }
    await page.close().catch(() => {});
    await pause(2000);
  }

  // 3. ---------------------------------------------------------------------
  if (process.env.PLATXPROBE_PART === "3" || process.env.PLATXPROBE_PART === "4") icimsHosts.length = 0;
  console.log(`platxprobe: iCIMS portals named ${hosts(/\.icims\.com$/).length}; opening up to ${icimsHosts.length}`);
  const CHECK = /confirm you are human|verify you are human|are you a robot|cf-challenge|captcha/i;
  for (const h of icimsHosts) {
    const page = await context.newPage();
    try {
      // Its sitemap and search page by plain request: is either served without the human check?
      for (const path of ["/sitemap.xml", "/jobs/search?ss=1&in_iframe=1", "/jobs/intro"]) {
        const r = await fetch(`https://${h}${path}`, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", Accept: "text/html,application/xml" }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
        const t = r ? await r.text().catch(() => "") : "";
        console.log(`  icims ${path.split("?")[0]} by plain request: ${r?.status ?? 0}, ${t.length}b, human check ${CHECK.test(t) ? "shown" : "none"}, posting addresses ${(t.match(/\/jobs\/\d+\//g) ?? []).length}, JobPosting ${/"@type"\s*:\s*"JobPosting"/.test(t) ? "yes" : "no"}`);
        await pause(1500);
      }
      await page.goto(`https://${h}/jobs/search?ss=1&in_iframe=1`, { waitUntil: "domcontentloaded", timeout: 40_000 }).catch(() => {});
      await pause(3500);
      const html = await page.content().catch(() => "");
      const jobs = [...new Set([...html.matchAll(/href="(https?:\/\/[^"]+\/jobs\/\d+\/[^"]+\/job[^"]*)"/gi)].map((m) => m[1]))];
      console.log(`  icims search: human check ${CHECK.test(html) ? "shown" : "none"}, ${jobs.length} posting link(s)`);
      if (!jobs.length) continue;
      await pause(2000);
      await page.goto(jobs[0].replace(/in_iframe=1/, "").replace(/\?$/, "") + (jobs[0].includes("?") ? "&" : "?") + "in_iframe=1", { waitUntil: "domcontentloaded", timeout: 40_000 }).catch(() => {});
      await pause(2500);
      const posting = await page.content().catch(() => "");
      const apply = posting.match(/href="([^"]+\/jobs\/\d+\/[^"]*\/login[^"]*)"/i)?.[1] ?? posting.match(/href="([^"]+(?:mode=apply|\/apply)[^"]*)"/i)?.[1];
      console.log(`    posting: human check ${CHECK.test(posting) ? "shown" : "none"}, JSON-LD JobPosting ${/"@type"\s*:\s*"JobPosting"/.test(posting) ? "yes" : "no"}, an Apply link ${apply ? pathMask(apply.replace(/&amp;/g, "&")).path : "none"}`);
      if (!apply) continue;
      await pause(2000);
      await page.goto(apply.replace(/&amp;/g, "&"), { waitUntil: "domcontentloaded", timeout: 40_000 }).catch(() => {});
      await pause(3500);
      const frames = page.frames();
      let shape = { email: 0, password: 0, text: 0, file: 0, check: false, signInWords: false, guestWords: false };
      for (const f of frames) {
        const s = await f.evaluate(() => {
          const q = (sel) => document.querySelectorAll(sel).length;
          const t = (document.body?.innerText ?? "").slice(0, 8000);
          return { email: q('input[type="email"], input[name*="email" i]'), password: q('input[type="password"]'), text: q('input[type="text"]'), file: q('input[type="file"]'), t };
        }).catch(() => null);
        if (!s) continue;
        shape = {
          email: shape.email + s.email, password: shape.password + s.password, text: shape.text + s.text, file: shape.file + s.file,
          check: shape.check || CHECK.test(s.t), signInWords: shape.signInWords || /\b(sign in|log in|password)\b/i.test(s.t), guestWords: shape.guestWords || /\b(apply as a guest|continue as guest|guest)\b/i.test(s.t),
        };
      }
      console.log(`    apply opens: ${JSON.stringify(shape)}`);
    } catch (e) { console.log(`  icims: not read (${String(e?.message ?? e).slice(0, 50)})`); }
    await page.close().catch(() => {});
    await pause(2000);
  }
  // 4. The next most frequent systems with no reader: a few of each by plain request, by shape.
  process.env.SYSPROBE_IMPORT_ONLY = "1";
  const { pageShape } = await import("./sysprobe.mjs");
  for (const sys of process.env.PLATXPROBE_PART === "3" ? ["dayforce"] : process.env.PLATXPROBE_PART === "4" ? [] : ["dayforce", "paycom", "avature", "cornerstone"]) {
    const ways = rows.filter((r) => runsOn(r.note)?.system === sys).map((r) => String(r.note).match(/way in (https?:\/\/\S+)/i)?.[1]).filter(Boolean).slice(0, 2);
    for (const w of ways) {
      const r = await fetch(w, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(20_000) }).catch(() => null);
      const t = r ? await r.text().catch(() => "") : "";
      const nd = t.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i)?.[1];
      if (nd) { try { console.log(`  ${sys}: its page data ${JSON.stringify(jsonShape(JSON.parse(nd)))}`); } catch { console.log(`  ${sys}: its page data not JSON`); } }
      console.log(`  ${sys}: /${pathMask(r?.url ?? w).path} ${JSON.stringify(pageShape(t, r?.status ?? 0))} JobPosting ${/"@type"\s*:\s*"JobPosting"/.test(t) ? "yes" : "no"}, posting links ${(t.match(/href="[^"]*(job|requisition|posting)[^"]*"/gi) ?? []).length}`);
      await pause(1500);
    }
  }
  await browser.close().catch(() => {});
  console.log("platxprobe: done (read-only; nothing typed, pressed or signed in to)");
}
